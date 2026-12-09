"""Budget guard: the enforcement half of the Mission Control worker spend cap.

A Cloud Billing budget only notifies; it never caps spend. This function is subscribed to the budget's Pub/Sub topic
and acts on `costAmount / budgetAmount` in every notification (the budget publishes repeatedly, so the check is
level-triggered and idempotent, not edge-triggered):

  ratio >= STOP_PERCENT   (default 100%): stop the worker VM. Compute and the ephemeral IP stop accruing; the disk does not.
  ratio >= DETACH_PERCENT (default 150%): also detach the project's billing account. Everything stops. Re-link is manual.

Known limits (documented in docs/operations/gcp-worker-provisioning.md): billing data lags by hours, so spend can overshoot
the threshold by one lag window; this is a bounded stop, not a guarantee. The function never restarts the VM.

Pinned to ONE project and ONE instance via environment; it never reads a project id from the message.
"""

import base64
import json
import logging
import os

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("budget_guard")

RUNNING_STATES = {"PROVISIONING", "STAGING", "RUNNING", "REPAIRING"}


def decide(cost, budget, stop_percent=100.0, detach_percent=150.0):
    """Pure decision: which actions a (cost, budget) pair requires. Returns a list of 'stop'/'detach'."""
    if budget is None or budget <= 0 or cost is None or cost < 0:
        return []
    ratio = cost / budget * 100.0
    actions = []
    if ratio >= stop_percent:
        actions.append("stop")
    if ratio >= detach_percent:
        actions.append("detach")
    return actions


def parse_notification(event):
    """Extract (payload dict) from a Pub/Sub CloudEvent or legacy event. Raises ValueError on malformed input."""
    data = event
    if hasattr(event, "data"):  # CloudEvent
        data = event.data
    if isinstance(data, dict) and "message" in data:
        data = data["message"].get("data")
    elif isinstance(data, dict) and "data" in data:
        data = data["data"]
    if not data:
        raise ValueError("empty Pub/Sub message")
    try:
        return json.loads(base64.b64decode(data).decode("utf-8"))
    except Exception as exc:  # noqa: BLE001 - any decode failure is a malformed message
        raise ValueError("undecodable budget notification") from exc


def _config():
    return {
        "project": os.environ["TARGET_PROJECT_ID"],
        "zone": os.environ["TARGET_ZONE"],
        "instance": os.environ["TARGET_INSTANCE"],
        "billing_account": os.environ["TARGET_BILLING_ACCOUNT"],
        "budget_name": os.environ.get("EXPECTED_BUDGET_NAME", ""),
        "stop_percent": float(os.environ.get("STOP_PERCENT", "100")),
        "detach_percent": float(os.environ.get("DETACH_PERCENT", "150")),
    }


def stop_instance(compute, cfg):
    inst = compute.instances().get(project=cfg["project"], zone=cfg["zone"], instance=cfg["instance"]).execute()
    status = inst.get("status")
    if status in RUNNING_STATES:
        compute.instances().stop(project=cfg["project"], zone=cfg["zone"], instance=cfg["instance"]).execute()
        log.warning("STOPPED instance %s (was %s)", cfg["instance"], status)
        return "stopped"
    log.info("instance %s already %s; nothing to stop", cfg["instance"], status)
    return "already-stopped"


def detach_billing(billing, cfg):
    name = f"projects/{cfg['project']}"
    info = billing.projects().getBillingInfo(name=name).execute()
    if not info.get("billingEnabled"):
        log.info("billing already detached for %s", cfg["project"])
        return "already-detached"
    if info.get("billingAccountName") != f"billingAccounts/{cfg['billing_account']}":
        # Not the account we were provisioned against: do not touch it.
        log.error("refusing to detach: unexpected billing account %s", info.get("billingAccountName"))
        return "refused-unexpected-account"
    billing.projects().updateBillingInfo(name=name, body={"billingAccountName": ""}).execute()
    log.critical("BILLING DETACHED for project %s", cfg["project"])
    return "detached"


def _clients():
    import google.auth
    from googleapiclient import discovery

    creds, _ = google.auth.default()
    return (
        discovery.build("compute", "v1", credentials=creds, cache_discovery=False),
        discovery.build("cloudbilling", "v1", credentials=creds, cache_discovery=False),
    )


def handle(payload, cfg, compute_factory=_clients):
    """Apply a budget notification. `compute_factory` returns (compute, billing); injectable for tests."""
    drill = bool(payload.get("drill"))
    if cfg["budget_name"] and payload.get("budgetDisplayName") != cfg["budget_name"]:
        log.warning("ignoring notification for budget %r", payload.get("budgetDisplayName"))
        return {"ignored": True}
    cost = payload.get("costAmount")
    budget = payload.get("budgetAmount")
    if not isinstance(cost, (int, float)) or not isinstance(budget, (int, float)):
        log.error("notification without numeric costAmount/budgetAmount; no action")
        return {"error": "malformed"}
    actions = decide(cost, budget, cfg["stop_percent"], cfg["detach_percent"])
    log.info("cost=%.2f budget=%.2f actions=%s drill=%s", cost, budget, actions, drill)
    results = {}
    if not actions:
        return {"actions": [], "results": results}
    if drill:
        log.warning("DRILL: would perform %s; no change made", actions)
        return {"actions": actions, "drill": True, "results": results}
    compute, billing = compute_factory()
    if "stop" in actions:
        results["stop"] = stop_instance(compute, cfg)
    if "detach" in actions:
        results["detach"] = detach_billing(billing, cfg)
    return {"actions": actions, "results": results}


def budget_guard(cloud_event):
    """Entry point (Cloud Run functions, CloudEvent, Pub/Sub trigger)."""
    payload = parse_notification(cloud_event)
    return handle(payload, _config())

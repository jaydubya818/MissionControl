// Reliability drill: pure planning, evidence evaluation and intervention accounting.
// Side effects (signals, Convex reads, files) live in scripts/qualification/reliability-drill.mjs and are injected,
// so every function here is deterministic and tested against fixtures. Runbook: docs/qualification/reliability-drill-runbook.md
import { FORBIDDEN_DEPLOYMENTS, HEARTBEAT_MS, LEASE_MS, QUALIFICATION_DEPLOYMENT, SCENARIOS } from "../../lib/recovery-scenario.mjs";

export const DRILL_SCENARIOS = Object.freeze(["stop-worker-mid-attempt", "kill-worker-mid-attempt", "partition-worker-past-lease"]);
export const READ_ONLY_TABLES = Object.freeze([
  "workflowRuns", "runEvents", "runArtifacts", "serviceCommandReceipts", "workOrders", "workOrderEvents", "workspaceHostBindings",
]);

/** Ordered drill steps and the exact records that prove each one. */
export const DRILL_STEPS = Object.freeze([
  { id: "baseline", title: "Baseline: one RUNNING Attempt with a live lease",
    proof: ["workflowRuns[target]: status RUNNING, lease.{leaseId,workerId,workerSessionId,workerGeneration,expiresAt}"] },
  { id: "interrupt", title: "Worker interruption mid-Attempt",
    proof: ["drill timeline: signal + wall-clock T0", "workflowRuns[target].lease.heartbeatAt <= T0 + one heartbeat (no renewal after T0)"] },
  { id: "detect", title: "Failure detection by lease expiry",
    proof: ["workflowRuns[target].lease.expiresAt (last renewal) is the earliest instant the control plane may act",
      "workflowRuns[target].completedAt >= that instant (no premature steal)"] },
  { id: "recover", title: "Lease recovery: Attempt closed as LOST, never handed to a new executor",
    proof: ["workflowRuns[target]: status FAILED, runtimeDisposition LOST, lease cleared",
      "runEvents: exactly one RUN_FAILED with idempotencyKey factory-worker-lost:<runId>:<leaseId>, errorCategory FACTORY_WORKER_LOST"] },
  { id: "duplicate-protection", title: "No second execution of the same Attempt",
    proof: ["runEvents: exactly one factory-lease:<runId>:<leaseId>:claimed for the target (one distinct lease ever)",
      "runEvents/runArtifacts of the target: nothing authored by a worker after lease.expiresAt",
      "serviceCommandReceipts for the target after lease.expiresAt: none SUCCEEDED for attempts.renew/attempts.report"] },
  { id: "retry", title: "Factory-managed retry / repair as a NEW Attempt",
    proof: ["workflowRuns[retry].metadata.retryOfWorkflowRunId == target._id, different _id/runId, same workOrderId, _creationTime >= target.completedAt",
      "workOrderEvents RUN_RETRIED (actorType shows whether a human or the factory initiated it)",
      "runEvents: factory-lease:<retryRunId>:<leaseId>:claimed with a leaseId different from the target's"] },
  { id: "artifact-preservation", title: "Artifacts and workspace of the interrupted Attempt preserved",
    proof: ["runArtifacts[target]: every pre-T0 artifact id and contentHash still present",
      "RUN_FAILED event metadata.workspaceCleanup == PRESERVE_FOR_OPERATOR_INSPECTION"] },
  { id: "fresh-verification", title: "Fresh verification of the retried candidate",
    proof: ["workflowRuns[verification]: attemptPurpose VERIFICATION, created after T0, status COMPLETED",
      "verificationAttemptBinding.sourceAttemptId == retry._id; verificationSubjectDigest not reused from the interrupted Attempt"] },
  { id: "interventions", title: "Human-intervention counter",
    proof: ["interventions ledger (JSONL): entries with countsAsIntervention true; planned approval gates reported separately"] },
]);

/** Intervention taxonomy. `counts` false only for entries that change nothing or are planned gates. */
export const INTERVENTION_KINDS = Object.freeze({
  MANUAL_WORKER_RESTART: { counts: true, note: "Operator restarted the worker (a supervisor restart is SUPERVISOR_RESTART, not this)" },
  SUPERVISOR_RESTART: { counts: false, note: "launchd KeepAlive or another supervisor restarted the worker without a human" },
  MANUAL_DISPATCH: { counts: true, note: "Operator dispatched a WorkOrder/Attempt by hand" },
  MANUAL_RETRY: { counts: true, note: "Operator started a retry instead of the factory retrying" },
  MANUAL_CANCEL: { counts: true, note: "Operator canceled an Attempt" },
  WORKSPACE_EDIT: { counts: true, note: "Any hand edit to the worktree, repository, branch or PR" },
  CONFIG_CHANGE: { counts: true, note: "Environment, flag, policy or deployment change" },
  DATA_FIX: { counts: true, note: "Direct database/record correction" },
  ESCALATION_ANSWER: { counts: true, note: "Operator answered a factory question outside a declared approval gate" },
  APPROVAL_GATE: { counts: false, note: "A declared, planned approval (reported separately as requiredApprovals)", gate: true },
  OBSERVATION: { counts: false, note: "Read-only inspection" },
});

export function interventionEntry({ kind, reason, runbookStep, actor = "operator", at = Date.now() }) {
  const spec = INTERVENTION_KINDS[kind];
  if (!spec) throw new Error(`Unknown intervention kind ${kind}. Use one of: ${Object.keys(INTERVENTION_KINDS).join(", ")}`);
  if (!reason || !String(reason).trim()) throw new Error("An intervention needs a reason.");
  return { at, actor, kind, reason: String(reason).trim(), runbookStep: runbookStep ?? null,
    countsAsIntervention: spec.counts, plannedGate: Boolean(spec.gate) };
}

export function summarizeInterventions(entries) {
  const list = entries ?? [];
  const byKind = {};
  for (const entry of list) byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
  return {
    humanInterventions: list.filter((entry) => entry.countsAsIntervention).length,
    requiredApprovals: list.filter((entry) => entry.plannedGate).length,
    observations: list.filter((entry) => entry.kind === "OBSERVATION").length,
    supervisorRestarts: list.filter((entry) => entry.kind === "SUPERVISOR_RESTART").length,
    byKind,
  };
}

export function parseLedger(text) {
  return String(text ?? "").split("\n").map((line) => line.trim()).filter(Boolean).map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error(`Ledger line ${index + 1} is not valid JSON.`); }
  });
}

export function parseDrillArguments(argv) {
  const options = { command: "plan", execute: false, owned: false, deployment: undefined, scenario: undefined, workerPid: undefined,
    targetRun: undefined, outDir: undefined, bundle: undefined, ledger: undefined, kind: undefined, reason: undefined, step: undefined,
    pollMs: 10_000, observeMs: undefined };
  const args = [...argv];
  if (args[0] && !args[0].startsWith("--")) options.command = args.shift();
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    const next = () => { if (index + 1 >= args.length) throw new Error(`${value} needs a value`); return args[++index]; };
    if (value === "--execute") options.execute = true;
    else if (value === "--i-own-this-workload") options.owned = true;
    else if (value === "--deployment") options.deployment = next();
    else if (value === "--scenario") options.scenario = next();
    else if (value === "--worker-pid") options.workerPid = Number(next());
    else if (value === "--target-run") options.targetRun = next();
    else if (value === "--out-dir") options.outDir = next();
    else if (value === "--bundle") options.bundle = next();
    else if (value === "--ledger") options.ledger = next();
    else if (value === "--kind") options.kind = next();
    else if (value === "--reason") options.reason = next();
    else if (value === "--step") options.step = next();
    else if (value === "--poll-ms") options.pollMs = Number(next());
    else if (value === "--observe-ms") options.observeMs = Number(next());
    else throw new Error(`Unknown argument: ${value}`);
  }
  if (!["plan", "run", "evaluate", "intervene", "summary"].includes(options.command)) throw new Error(`Unknown command ${options.command}`);
  return options;
}

/** Refusal reasons shared by every command that could touch a deployment or a process. */
export function drillRefusal(options) {
  if (options.command === "evaluate") return options.bundle ? null : "--bundle <file> is required.";
  if (options.command === "summary") return options.ledger ? null : "--ledger <file> is required.";
  if (options.command === "intervene") {
    if (!options.ledger) return "--ledger <file> is required.";
    if (!options.kind || !options.reason) return "--kind and --reason are required.";
    return null;
  }
  if (!options.deployment) return "An explicit --deployment is required (use 'local' for a local backend).";
  if (options.deployment !== "local" && !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment)) return "Deployment name is invalid.";
  if (FORBIDDEN_DEPLOYMENTS.includes(options.deployment)) return `Deployment ${options.deployment} is outside this workload's authority.`;
  if (!DRILL_SCENARIOS.includes(options.scenario)) return `--scenario must be one of: ${DRILL_SCENARIOS.join(", ")}.`;
  if (options.execute) {
    if (options.command !== "run") return "--execute is only valid with the run command.";
    if (options.deployment === QUALIFICATION_DEPLOYMENT && !options.owned) {
      return `${QUALIFICATION_DEPLOYMENT} is the live qualification control plane; pass --i-own-this-workload only from the session that owns it.`;
    }
    if (!(Number.isSafeInteger(options.workerPid) && options.workerPid > 1)) return "--execute requires --worker-pid of the factory worker process.";
    if (!options.targetRun) return "--execute requires --target-run <workflowRuns _id> of the single RUNNING Attempt.";
    if (!options.outDir) return "--execute requires --out-dir for the evidence bundle.";
  }
  return null;
}

export function planDrill(options) {
  const scenario = SCENARIOS[options.scenario];
  const target = !options.deployment || options.deployment === "local" ? "" : ` --deployment ${options.deployment}`;
  const injectionEnd = Math.max(0, ...scenario.signals.map((step) => step.afterMs));
  return {
    mode: options.execute ? "EXECUTE" : "DRY_RUN",
    deployment: options.deployment,
    scenario: options.scenario,
    summary: scenario.summary,
    timing: { leaseMs: LEASE_MS, heartbeatMs: HEARTBEAT_MS, observeAtLeastMs: injectionEnd + LEASE_MS + 2 * HEARTBEAT_MS + 30_000 },
    steps: DRILL_STEPS.map((step) => ({ id: step.id, title: step.title, proof: step.proof })),
    injections: scenario.signals.map((step) => ({ ...step, pid: options.workerPid ?? "<worker-pid>" })),
    readOnlyCapture: READ_ONLY_TABLES.map((table) => `npx convex data ${table} --limit 200 --format jsonl${target}`),
    executionIds: ["attempt _id and runId", "lease.leaseId / workerSessionId / workerGeneration",
      "Convex log executionId and requestId for serviceCommands:claim|renew|report and factory/attempts:* (npx convex logs --history --jsonl, read-only)"],
    interventionLedger: "Append every human action: node scripts/qualification/reliability-drill.mjs intervene --ledger <file> --kind <KIND> --reason <text>",
    note: options.execute ? "EXECUTE sends only the listed POSIX signals to the verified worker PID and reads Convex read-only."
      : "DRY RUN: nothing was sent, read or written.",
  };
}

const rowsOf = (snapshot, table) => (snapshot?.[table] ?? []);
const idOf = (row) => String(row?._id ?? "");
const check = (id, pass, detail, evidence = []) => ({ id, pass: Boolean(pass), detail, evidence });
const claimKey = (runId, leaseId) => `factory-lease:${runId}:${leaseId}:claimed`;
const isClaim = (event) => /^factory-lease:.*:claimed$/.test(String(event.idempotencyKey ?? ""));

/**
 * Evaluate a captured bundle. Never throws on missing data: missing evidence is a failed check, so an
 * incomplete capture cannot pass.
 *   bundle = { target: {attemptId, runId, leaseId, leaseExpiresAt}, injectedAt, before: snapshot, after: snapshot,
 *              interventions: [...], logs?: [...] }
 */
export function evaluateDrill(bundle) {
  const target = bundle?.target ?? {};
  const T0 = bundle?.injectedAt;
  const before = bundle?.before ?? {};
  const after = bundle?.after ?? {};
  const results = [];
  const attemptBefore = rowsOf(before, "workflowRuns").find((row) => idOf(row) === target.attemptId);
  const attempt = rowsOf(after, "workflowRuns").find((row) => idOf(row) === target.attemptId);
  const lease = attemptBefore?.lease;
  const lastExpiry = Math.max(target.leaseExpiresAt ?? 0, lease?.expiresAt ?? 0);
  const eventsOf = (runDocId) => rowsOf(after, "runEvents").filter((event) => String(event.workflowRunId) === String(runDocId));

  results.push(check("baseline",
    attemptBefore?.status === "RUNNING" && Boolean(lease?.leaseId) && lease.leaseId === target.leaseId && lastExpiry > T0,
    attemptBefore ? `status=${attemptBefore.status} lease=${lease?.leaseId ?? "none"} expiresAt=${lease?.expiresAt ?? "n/a"}` : "target Attempt missing from the before snapshot",
    [{ table: "workflowRuns", id: target.attemptId }]));

  const postHeartbeat = attempt?.lease?.heartbeatAt ?? lease?.heartbeatAt;
  results.push(check("interrupt",
    Number.isFinite(T0) && (postHeartbeat === undefined || postHeartbeat <= T0 + HEARTBEAT_MS),
    `T0=${T0}; last lease.heartbeatAt=${postHeartbeat ?? "cleared"}`, [{ table: "workflowRuns", id: target.attemptId }]));

  const detectedAt = attempt?.completedAt;
  // A graceful stop (SIGTERM) is announced by the lease holder before expiry; a crash can only be detected after it.
  const graceful = attempt?.runtimeDisposition === "INTERRUPTED";
  const fenceAt = graceful ? detectedAt : lastExpiry;
  results.push(check("detect",
    attempt?.status === "FAILED" && (graceful ? detectedAt >= T0 : detectedAt >= lastExpiry),
    attempt?.status === "FAILED"
      ? `closed at ${detectedAt}; last lease expiry ${lastExpiry}; detection latency after expiry ${detectedAt - lastExpiry} ms`
      : `Attempt is ${attempt?.status ?? "missing"}; not yet detected`,
    [{ table: "workflowRuns", id: target.attemptId }]));

  const closeKey = graceful ? "factory-worker-interrupted" : "factory-worker-lost";
  const lostEvents = eventsOf(target.attemptId).filter((event) =>
    String(event.idempotencyKey ?? "").startsWith(`${closeKey}:${target.runId}:`));
  // The interruption record is the durable proof of ownership and of the exact last checkpoint (when present).
  const record = attempt?.metadata?.interruption;
  const recordOk = record === undefined || (record.holder?.leaseId === target.leaseId && Boolean(record.lastCheckpoint) && record.workspace === "PRESERVED_FOR_RECOVERY");
  results.push(check("recover",
    attempt?.status === "FAILED" && ["LOST", "INTERRUPTED"].includes(attempt.runtimeDisposition) && !attempt.lease && recordOk
      && lostEvents.length === 1 && lostEvents[0].eventType === "RUN_FAILED" && lostEvents[0].errorCategory === "FACTORY_WORKER_LOST"
      && lostEvents[0].metadata?.priorLeaseId === target.leaseId,
    `status=${attempt?.status} disposition=${attempt?.runtimeDisposition} leaseCleared=${!attempt?.lease} lostEvents=${lostEvents.length}`,
    lostEvents.map((event) => ({ table: "runEvents", id: idOf(event) }))));

  const claims = eventsOf(target.attemptId).filter(isClaim);
  const distinctLeases = new Set(claims.map((event) => event.idempotencyKey));
  const workerEventsAfterExpiry = eventsOf(target.attemptId).filter((event) =>
    event._creationTime > fenceAt && event.actor !== "service:factory-control-plane" && !String(event.actor ?? "").startsWith("service:factory-restart-recovery"));
  const artifactsAfterExpiry = rowsOf(after, "runArtifacts").filter((artifact) =>
    String(artifact.workflowRunId) === target.attemptId && artifact._creationTime > fenceAt);
  const acceptedLate = rowsOf(after, "serviceCommandReceipts").filter((receipt) =>
    String(receipt.workflowRunId) === target.attemptId && ["attempts.renew", "attempts.report"].includes(receipt.capability)
    && receipt.receivedAt > fenceAt && receipt.status === "SUCCEEDED");
  const replayed = rowsOf(after, "serviceCommandReceipts").filter((receipt) =>
    receipt.replayDetectedAt !== undefined && String(receipt.workflowRunId) === target.attemptId);
  results.push(check("duplicate-protection",
    distinctLeases.size === 1 && claims[0]?.idempotencyKey === claimKey(target.runId, target.leaseId)
      && workerEventsAfterExpiry.length === 0 && artifactsAfterExpiry.length === 0 && acceptedLate.length === 0,
    `distinctLeases=${distinctLeases.size} workerEventsAfterExpiry=${workerEventsAfterExpiry.length} artifactsAfterExpiry=${artifactsAfterExpiry.length} `
      + `lateAcceptedCommands=${acceptedLate.length} replayDetected=${replayed.length}`,
    [...claims, ...workerEventsAfterExpiry].map((event) => ({ table: "runEvents", id: idOf(event) }))
      .concat(acceptedLate.map((receipt) => ({ table: "serviceCommandReceipts", id: idOf(receipt) })))));

  const retry = rowsOf(after, "workflowRuns").find((row) => idOf(row) !== target.attemptId
    && String(row.metadata?.retryOfWorkflowRunId ?? "") === target.attemptId);
  const retryEvent = rowsOf(after, "workOrderEvents").find((event) => event.eventType === "RUN_RETRIED"
    && String(event.metadata?.retryOfWorkflowRunId ?? "") === target.attemptId);
  const retryClaims = retry ? eventsOf(idOf(retry)).filter(isClaim) : [];
  const retryNewLease = retryClaims.length > 0 && !retryClaims.some((event) => event.idempotencyKey === claimKey(target.runId, target.leaseId));
  results.push(check("retry",
    Boolean(retry) && retry.runId !== target.runId && String(retry.workOrderId) === String(attempt?.workOrderId ?? attemptBefore?.workOrderId)
      && retry._creationTime >= (attempt?.completedAt ?? Infinity) && Boolean(retryEvent) && retryNewLease,
    retry ? `retry=${retry.runId} status=${retry.status} initiatedBy=${retryEvent?.actorType ?? "unknown"}:${retryEvent?.actorId ?? "n/a"} newLease=${retryNewLease}`
      : "no Attempt references the interrupted Attempt as its retry source",
    [retry && { table: "workflowRuns", id: idOf(retry) }, retryEvent && { table: "workOrderEvents", id: idOf(retryEvent) }].filter(Boolean)));

  const artifactsBefore = rowsOf(before, "runArtifacts").filter((artifact) => String(artifact.workflowRunId) === target.attemptId);
  const artifactsAfter = rowsOf(after, "runArtifacts").filter((artifact) => String(artifact.workflowRunId) === target.attemptId);
  const missing = artifactsBefore.filter((artifact) => {
    const kept = artifactsAfter.find((candidate) => idOf(candidate) === idOf(artifact));
    return !kept || kept.contentHash !== artifact.contentHash;
  });
  results.push(check("artifact-preservation",
    missing.length === 0 && lostEvents[0]?.metadata?.workspaceCleanup === "PRESERVE_FOR_OPERATOR_INSPECTION",
    `preT0=${artifactsBefore.length} missingOrChanged=${missing.length} workspaceCleanup=${lostEvents[0]?.metadata?.workspaceCleanup ?? "n/a"}`,
    missing.map((artifact) => ({ table: "runArtifacts", id: idOf(artifact) }))));

  const idsBefore = new Set(rowsOf(before, "workflowRuns").map(idOf));
  const verification = retry && rowsOf(after, "workflowRuns").find((row) => row.attemptPurpose === "VERIFICATION"
    && String(row.verificationAttemptBinding?.sourceAttemptId ?? "") === idOf(retry));
  const originalSubject = attemptBefore?.verificationSubject?.digest ?? attempt?.verificationSubject?.digest;
  results.push(check("fresh-verification",
    Boolean(verification) && !idsBefore.has(idOf(verification)) && verification._creationTime > T0 && verification.status === "COMPLETED"
      && (!originalSubject || verification.verificationAttemptBinding?.verificationSubjectDigest !== originalSubject),
    verification ? `verification=${verification.runId} status=${verification.status} subject=${verification.verificationAttemptBinding?.verificationSubjectDigest ?? "n/a"}`
      : "no VERIFICATION Attempt bound to the retried Attempt",
    verification ? [{ table: "workflowRuns", id: idOf(verification) }] : []));

  // The counter cannot be gamed by forgetting to log: a retry or dispatch that the control plane itself records as
  // HUMAN-initiated counts even when the ledger has no matching entry. (A restart continuation is recorded with
  // actorType SYSTEM and needs no intervention; a human retry is the one intervention a manual recovery costs.)
  const ledger = [...(bundle?.interventions ?? [])];
  const humanRetry = retryEvent?.actorType === "HUMAN";
  const ledgerHasRetry = ledger.some((entry) => ["MANUAL_RETRY", "MANUAL_DISPATCH"].includes(entry.kind));
  const derived = humanRetry && !ledgerHasRetry
    ? [interventionEntry({ kind: "MANUAL_RETRY", actor: String(retryEvent.actorId ?? "unknown"), at: retryEvent.timestamp ?? retryEvent._creationTime,
      reason: "Derived from workOrderEvents RUN_RETRIED with actorType HUMAN; not present in the ledger", runbookStep: "retry" })]
    : [];
  const interventions = { ...summarizeInterventions([...ledger, ...derived]), derivedFromRecords: derived.length };
  results.push(check("interventions", true,
    `humanInterventions=${interventions.humanInterventions} requiredApprovals=${interventions.requiredApprovals} derivedFromRecords=${derived.length}`,
    derived.length ? [{ table: "workOrderEvents", id: idOf(retryEvent) }] : []));

  const failed = results.filter((result) => !result.pass).map((result) => result.id);
  return {
    verdict: failed.length === 0 ? "PASS" : "FAIL",
    failed,
    results,
    interventions,
    executionIds: {
      attemptId: target.attemptId, runId: target.runId, leaseId: target.leaseId,
      retryAttemptId: retry ? idOf(retry) : null, retryRunId: retry?.runId ?? null,
      verificationAttemptId: verification ? idOf(verification) : null,
      convexExecutionIds: (bundle?.logs ?? []).map((log) => ({ identifier: log.identifier, executionId: log.executionId, requestId: log.requestId, at: log.timestamp })),
    },
    detectionLatencyMs: attempt?.completedAt && lastExpiry ? attempt.completedAt - lastExpiry : null,
    timeToRetryMs: retry && T0 ? retry._creationTime - T0 : null,
  };
}

/** Keep only Convex log events that identify claim/renew/report/lost-lease executions inside the drill window. */
export function pickExecutionLogs(lines, { fromMs, toMs }) {
  const interesting = /^(serviceCommands:(claim|renew|report|complete|deny)|factory\/attempts:(claimInternal|renewInternal|reportInternal))/;
  return lines.filter((line) => line && typeof line.identifier === "string" && interesting.test(line.identifier)
    && line.timestamp * 1000 >= fromMs && line.timestamp * 1000 <= toMs)
    .map((line) => ({ identifier: line.identifier, executionId: line.executionId, requestId: line.requestId, timestamp: line.timestamp,
      success: line.success ?? null, udfType: line.udfType }));
}

/**
 * Evidence capture keeps an allow-listed projection of each row: enough to prove every step, none of the
 * large or sensitive payloads (execution manifests, workflow snapshots, prompts, environment values).
 */
export const CAPTURE_FIELDS = Object.freeze({
  workflowRuns: ["_id", "_creationTime", "runId", "status", "attemptPurpose", "workOrderId", "workOrderRevisionNumber", "missionId", "projectId",
    "hostBindingId", "branch", "executionPhase", "runtimeDisposition", "runtimeDispositionReason", "completedAt", "failureReason", "failureClass",
    "failureCode", "lease", "cancellationRequestedAt", "factoryContinuation", "executionManifestDigest", "verificationAttemptBinding",
    "metadata.retryOfWorkflowRunId", "metadata.retryOfRunId", "metadata.retryReason", "verificationSubject.digest"],
  runEvents: ["_id", "_creationTime", "workflowRunId", "idempotencyKey", "eventType", "sequenceNumber", "actor", "status", "errorCategory",
    "metadata.disposition", "metadata.interruption", "metadata.restartContinuation", "metadata.priorLeaseId", "metadata.priorWorkerId", "metadata.priorWorkerSessionId", "metadata.workspaceCleanup"],
  runArtifacts: ["_id", "_creationTime", "workflowRunId", "idempotencyKey", "artifactType", "name", "contentHash", "createdAt"],
  serviceCommandReceipts: ["_id", "_creationTime", "workflowRunId", "capability", "commandId", "status", "reason", "receivedAt", "completedAt",
    "attemptCount", "replayDetectedAt"],
  workOrders: ["_id", "_creationTime", "state", "currentRevisionNumber", "currentExecutionRunId", "missionId"],
  workOrderEvents: ["_id", "_creationTime", "workOrderId", "workflowRunId", "eventType", "actorType", "actorId", "timestamp",
    "metadata.retryOfWorkflowRunId", "metadata.retryOfRunId", "metadata.recoveryRunId"],
  workspaceHostBindings: ["_id", "hostId", "status", "dirty", "baseCommit", "observedCommit", "capacity", "workerRuntime.sessionId",
    "workerRuntime.generation", "workerRuntime.readiness"],
});

export function projectRow(table, row) {
  const fields = CAPTURE_FIELDS[table];
  if (!fields) throw new Error(`Table ${table} is not an allowed capture table.`);
  const out = {};
  for (const path of fields) {
    const parts = path.split(".");
    let source = row;
    for (const part of parts) source = source == null ? undefined : source[part];
    if (source === undefined) continue;
    let cursor = out;
    parts.slice(0, -1).forEach((part) => { cursor = cursor[part] ??= {}; });
    cursor[parts.at(-1)] = source;
  }
  return out;
}

export function projectSnapshot(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.map((row) => projectRow(table, row))]));
}

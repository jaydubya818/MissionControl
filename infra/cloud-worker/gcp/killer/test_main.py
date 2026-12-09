"""Offline tests for the budget guard. Run: python3 -I infra/cloud-worker/gcp/killer/test_main.py (no GCP calls)."""

import base64
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import main  # noqa: E402

CFG = {
    "project": "p",
    "zone": "us-central1-a",
    "instance": "vm",
    "billing_account": "AAA",
    "budget_name": "",
    "stop_percent": 100.0,
    "detach_percent": 150.0,
}


class Fake:
    """Records calls; mimics googleapiclient's .resource().method(...).execute() chain."""

    def __init__(self, status="RUNNING", billing_enabled=True, account="billingAccounts/AAA"):
        self.calls = []
        self.status = status
        self.billing_enabled = billing_enabled
        self.account = account

    def instances(self):
        return self

    def projects(self):
        return self

    def get(self, **kw):
        return self._ex(lambda: {"status": self.status})

    def stop(self, **kw):
        self.calls.append("stop")
        return self._ex(lambda: {})

    def getBillingInfo(self, **kw):
        return self._ex(lambda: {"billingEnabled": self.billing_enabled, "billingAccountName": self.account})

    def updateBillingInfo(self, **kw):
        self.calls.append(("detach", kw["body"]))
        return self._ex(lambda: {})

    def _ex(self, fn):
        class R:
            def execute(_self):
                return fn()

        return R()


def factory(f):
    return lambda: (f, f)


class DecideTests(unittest.TestCase):
    def test_thresholds(self):
        self.assertEqual(main.decide(74.99, 75), [])
        self.assertEqual(main.decide(75, 75), ["stop"])
        self.assertEqual(main.decide(112.49, 75), ["stop"])
        self.assertEqual(main.decide(112.5, 75), ["stop", "detach"])

    def test_bad_inputs_do_nothing(self):
        self.assertEqual(main.decide(None, 75), [])
        self.assertEqual(main.decide(10, 0), [])
        self.assertEqual(main.decide(-1, 75), [])


class HandleTests(unittest.TestCase):
    def test_under_budget_no_calls(self):
        f = Fake()
        main.handle({"costAmount": 10, "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(f.calls, [])

    def test_stop_at_100(self):
        f = Fake()
        out = main.handle({"costAmount": 76, "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(f.calls, ["stop"])
        self.assertEqual(out["results"]["stop"], "stopped")

    def test_stop_is_idempotent_when_already_stopped(self):
        f = Fake(status="TERMINATED")
        out = main.handle({"costAmount": 76, "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(f.calls, [])
        self.assertEqual(out["results"]["stop"], "already-stopped")

    def test_detach_at_150(self):
        f = Fake()
        main.handle({"costAmount": 120, "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(f.calls, ["stop", ("detach", {"billingAccountName": ""})])

    def test_detach_refused_for_unexpected_account(self):
        f = Fake(account="billingAccounts/OTHER")
        out = main.handle({"costAmount": 120, "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(out["results"]["detach"], "refused-unexpected-account")
        self.assertNotIn(("detach", {"billingAccountName": ""}), f.calls)

    def test_drill_changes_nothing(self):
        f = Fake()
        out = main.handle({"costAmount": 200, "budgetAmount": 75, "drill": True}, CFG, factory(f))
        self.assertEqual(f.calls, [])
        self.assertTrue(out["drill"])

    def test_other_budget_ignored(self):
        f = Fake()
        cfg = dict(CFG, budget_name="mine")
        out = main.handle({"costAmount": 200, "budgetAmount": 75, "budgetDisplayName": "other"}, cfg, factory(f))
        self.assertTrue(out["ignored"])
        self.assertEqual(f.calls, [])

    def test_non_numeric_does_nothing(self):
        f = Fake()
        out = main.handle({"costAmount": "x", "budgetAmount": 75}, CFG, factory(f))
        self.assertEqual(out["error"], "malformed")
        self.assertEqual(f.calls, [])


class ParseTests(unittest.TestCase):
    def test_roundtrip_and_malformed(self):
        body = base64.b64encode(json.dumps({"costAmount": 1}).encode()).decode()
        self.assertEqual(main.parse_notification({"message": {"data": body}}), {"costAmount": 1})
        with self.assertRaises(ValueError):
            main.parse_notification({"message": {}})
        with self.assertRaises(ValueError):
            main.parse_notification({"message": {"data": "!!notbase64json"}})


if __name__ == "__main__":
    unittest.main()

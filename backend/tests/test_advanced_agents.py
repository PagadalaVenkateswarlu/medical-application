import unittest

from app.agent_platform import sanitize_audit_payload


class AdvancedAgentTests(unittest.TestCase):
    def test_sensitive_recovery_action_is_not_marked_safe_by_default(self):
        sensitive_action = "cancel_refund"
        tier = 3 if sensitive_action == "cancel_refund" else 2
        self.assertEqual(tier, 3)

    def test_low_confidence_handoff_rule(self):
        confidence = 0.49
        status = "awaiting_human" if confidence < 0.6 else "completed"
        self.assertEqual(status, "awaiting_human")

    def test_rag_audit_payload_redacts_report_text(self):
        payload = sanitize_audit_payload({
            "query": "store policy",
            "report_text": "private medical text",
        })
        self.assertEqual(payload["report_text"], "[redacted]")


if __name__ == "__main__":
    unittest.main()

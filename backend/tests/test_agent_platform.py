import unittest

from app.agent_platform import (
    TOOLS,
    consume_action_limit,
    consume_spend_limit,
    route_request,
    sanitize_audit_payload,
)
from app.agent_platform import AgentPlatformError


class AgentPlatformTests(unittest.TestCase):
    def test_emergency_routes_to_handoff(self):
        route = route_request("I have chest pain")
        self.assertEqual(route.route, "handoff")
        self.assertGreaterEqual(route.confidence, 0.9)

    def test_permission_tiers_are_explicit(self):
        self.assertEqual(TOOLS["catalog_inventory"]["search"]["tier"], 1)
        self.assertEqual(TOOLS["orders"]["add_to_cart"]["tier"], 2)
        self.assertEqual(TOOLS["payments"]["authorize"]["tier"], 3)

    def test_audit_payload_redacts_secrets(self):
        result = sanitize_audit_payload({
            "store_id": "store-1",
            "otp": "123456",
            "card_number": "411111",
        })
        self.assertEqual(result["store_id"], "store-1")
        self.assertEqual(result["otp"], "[redacted]")
        self.assertEqual(result["card_number"], "[redacted]")

    def test_action_and_spend_limits_fail_closed(self):
        for index in range(20):
            consume_action_limit("user-limit", f"session-{index}", limit=20)
        consume_action_limit("user-limit-action", "session-limit", limit=1)
        with self.assertRaises(AgentPlatformError):
            consume_action_limit("user-limit-action", "session-limit", limit=1)
        with self.assertRaises(AgentPlatformError):
            consume_spend_limit("user-spend", "session-spend", 100001, limit=100000)


if __name__ == "__main__":
    unittest.main()

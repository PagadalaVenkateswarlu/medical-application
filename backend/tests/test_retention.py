import os
import unittest
from unittest.mock import patch

from app.retention import run_retention


class RetentionGuardTests(unittest.TestCase):
    def test_retention_does_not_open_database_without_approved_policy(self):
        with patch.dict(os.environ, {"RETENTION_POLICY_APPROVED": "false"}), patch(
            "app.retention.SessionLocal"
        ) as session_factory:
            with self.assertRaisesRegex(RuntimeError, "Retention is disabled"):
                run_retention()

        session_factory.assert_not_called()

    def test_retention_requires_explicit_approval(self):
        with patch.dict(os.environ, {}, clear=True), patch(
            "app.retention.SessionLocal"
        ) as session_factory:
            with self.assertRaisesRegex(RuntimeError, "periods and recovery behavior"):
                run_retention()

        session_factory.assert_not_called()


if __name__ == "__main__":
    unittest.main()

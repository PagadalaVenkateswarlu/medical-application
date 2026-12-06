import os
import unittest
from unittest.mock import Mock, patch

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/medicine"
)

from app.claude_ai import (
    ClaudeGatewayError,
    ClaudeRateLimitExceeded,
    EmergencySafetyStop,
    SlidingWindowRateLimiter,
    match_catalog_ids_with_claude,
)
from app.models import CustomerConsent


class ClaudeAITests(unittest.TestCase):
    def setUp(self):
        self.candidates = [
            {
                "id": 7,
                "name": "Paracetamol 500 mg tablet",
                "generic": "Paracetamol",
                "brand": "Calpol",
            }
        ]

    def test_limiter_caps_requests_and_releases_expired_slots(self):
        limiter = SlidingWindowRateLimiter(limit=2, window_seconds=60)
        limiter.consume("customer-1", "catalog", now=10)
        limiter.consume("customer-1", "catalog", now=20)
        with self.assertRaises(ClaudeRateLimitExceeded):
            limiter.consume("customer-1", "catalog", now=30)
        limiter.consume("customer-1", "catalog", now=71)

    def test_emergency_language_stops_before_model_request(self):
        with (
            patch.dict(
                os.environ,
                {"FEATURE_CLAUDE_CATALOG_MATCH": "true", "ANTHROPIC_API_KEY": "test-key"},
            ),
            patch("app.claude_ai.requests.post") as post,
        ):
            with self.assertRaisesRegex(EmergencySafetyStop, "Call emergency services now"):
                match_catalog_ids_with_claude(
                    "I have chest pain, find something",
                    self.candidates,
                    db=Mock(),
                    subject_id="customer-1",
                )
        post.assert_not_called()

    def test_requires_persisted_consent_and_feature_flag(self):
        db = Mock()
        db.get.return_value = None
        with self.assertRaisesRegex(ClaudeGatewayError, "Explicit consent"):
            match_catalog_ids_with_claude(
                "Paracetmol 500 mg",
                self.candidates,
                db=db,
                subject_id="customer-1",
            )
        consented_db = Mock()
        consented_db.get.return_value = CustomerConsent(
            subject_uid="customer-1",
            purpose="claude_catalog_match",
            consented=True,
            notice_version="v1",
        )
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ClaudeGatewayError, "not enabled"):
                match_catalog_ids_with_claude(
                    "Paracetmol 500 mg",
                    self.candidates,
                    db=consented_db,
                    subject_id="customer-1",
                )

    @patch("app.claude_ai.requests.post")
    def test_uses_only_retrieved_candidate_data_and_validates_json(self, post):
        response = Mock(ok=True, status_code=200)
        response.json.return_value = {
            "content": [{"type": "text", "text": '{"matched_ids":[7]}'}]
        }
        post.return_value = response
        with (
            patch.dict(
                os.environ,
                {
                    "FEATURE_CLAUDE_CATALOG_MATCH": "true",
                    "ANTHROPIC_API_KEY": "server-only",
                },
            ),
            patch("app.claude_ai._rate_limiter.consume"),
        ):
            db = Mock()
            db.get.return_value = CustomerConsent(
                subject_uid="customer-1",
                purpose="claude_catalog_match",
                consented=True,
                notice_version="v1",
            )
            result = match_catalog_ids_with_claude(
                "I need Paracetmol 500 mg for fever",
                self.candidates,
                db=db,
                subject_id="customer-1",
            )

        self.assertEqual(result, {7})
        self.assertEqual(post.call_args.kwargs["timeout"], (3, 8))
        self.assertEqual(post.call_args.kwargs["headers"]["x-api-key"], "server-only")
        sent = post.call_args.kwargs["json"]["messages"][0]["content"]
        self.assertIn('"query":"Paracetmol 500 mg"', sent)
        self.assertNotIn("fever", sent)
        self.assertNotIn("id", post.call_args.kwargs["headers"])

    @patch("app.claude_ai.requests.post")
    def test_retries_one_invalid_json_response_then_returns_friendly_error(self, post):
        invalid = Mock(ok=True, status_code=200)
        invalid.json.return_value = {"content": [{"type": "text", "text": "not json"}]}
        post.return_value = invalid
        with (
            patch.dict(
                os.environ,
                {
                    "FEATURE_CLAUDE_CATALOG_MATCH": "true",
                    "ANTHROPIC_API_KEY": "server-only",
                },
            ),
            patch("app.claude_ai._rate_limiter.consume"),
        ):
            db = Mock()
            db.get.return_value = CustomerConsent(
                subject_uid="customer-1",
                purpose="claude_catalog_match",
                consented=True,
                notice_version="v1",
            )
            with self.assertRaisesRegex(ClaudeGatewayError, "invalid catalog match"):
                match_catalog_ids_with_claude(
                    "Paracetmol 500 mg",
                    self.candidates,
                    db=db,
                    subject_id="customer-1",
                )
        self.assertEqual(post.call_count, 2)


if __name__ == "__main__":
    unittest.main()

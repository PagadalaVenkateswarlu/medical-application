import os
import unittest
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import Mock, patch

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg://test:test@localhost:5432/medicine"
)

from app.main import AIChatInput, customer_ai_chat
from app.models import CustomerConsent, Medicine, Store


class CustomerAIChatTests(unittest.TestCase):
    def setUp(self):
        self.user = SimpleNamespace(uid="customer-1", actor_uid=None)

    @patch("app.main.match_catalog_ids_with_claude")
    def test_emergency_query_stops_without_database_or_model_calls(self, match):
        db = Mock()
        result = customer_ai_chat(
            AIChatInput(store_id="store-1", message="I have chest pain"),
            self.user,
            db,
        )

        self.assertTrue(result["emergency_stop"])
        self.assertEqual(result["reply"], "Call emergency services now")
        db.get.assert_not_called()
        match.assert_not_called()

    @patch("app.main.match_catalog_ids_with_claude")
    def test_medical_advice_query_hands_off_without_model_call(self, match):
        db = Mock()
        result = customer_ai_chat(
            AIChatInput(store_id="store-1", message="What should I take for headache?"),
            self.user,
            db,
        )

        self.assertIn("talk to a pharmacist", result["reply"].casefold())
        self.assertEqual(result["products"], [])
        db.get.assert_not_called()
        match.assert_not_called()

    @patch("app.main.require_feature")
    @patch("app.main.match_catalog_ids_with_claude", return_value={7})
    def test_returns_only_matched_public_store_catalog_items(
        self, match, require_feature
    ):
        store = Store(id="store-1", public_storefront_enabled=True)
        consent = CustomerConsent(
            subject_uid="customer-1",
            purpose="ai_chat",
            consented=True,
            notice_version="v1",
        )
        medicine = Medicine(
            id=7,
            owner_id="store-1",
            name="Sample medicine 500 mg",
            generic="Sample ingredient",
            brand="Sample",
            stock=3,
            price=Decimal("12.50"),
            public_listed=True,
            prescription_required=False,
        )
        db = Mock()
        db.get.side_effect = lambda model, key: (
            consent if key == ("customer-1", "ai_chat") else store
        )
        db.scalars.return_value.all.return_value = [medicine]

        result = customer_ai_chat(
            AIChatInput(store_id="store-1", message="Sample medicine 500 mg"),
            self.user,
            db,
        )

        self.assertEqual(
            result["products"],
            [{
                "id": 7,
                "name": "Sample medicine 500 mg",
                "price": "12.50",
                "available": True,
                "prescription_required": False,
            }],
        )
        self.assertIn("public catalog listings", result["why"])
        self.assertEqual(require_feature.call_args_list[0].args, ("ai_chat",))
        self.assertEqual(
            require_feature.call_args_list[1].args,
            ("claude_catalog_match",),
        )
        self.assertEqual(match.call_args.kwargs["consent_purpose"], "ai_chat")
        self.assertEqual(match.call_args.kwargs["feature_name"], "ai_chat")
        self.assertEqual(db.commit.call_count, 1)

    @patch("app.main.require_feature")
    @patch("app.main.match_catalog_ids_with_claude")
    def test_requires_persisted_ai_consent(self, match, require_feature):
        db = Mock()
        db.get.return_value = None

        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as raised:
            customer_ai_chat(
                AIChatInput(store_id="store-1", message="Sample medicine"),
                self.user,
                db,
            )

        self.assertEqual(raised.exception.status_code, 403)
        match.assert_not_called()


if __name__ == "__main__":
    unittest.main()

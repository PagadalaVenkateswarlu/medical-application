import unittest
from datetime import date
from types import SimpleNamespace

from app.main import _cabinet_item_response
from app.medicine_safety import (
    SafetyPolicy,
    cabinet_expiry_reminder,
    cabinet_expiry_status,
    evaluate_medicine_safety,
    normalize_expiry_date,
)


class MedicineSafetyTests(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 12, 7)
        self.policy = SafetyPolicy(country_code="IN", allow_listings=True)
        self.item = {
            "expiry_date": date(2027, 12, 31),
            "pack_condition": "sealed",
            "storage_type": "ambient",
            "is_controlled": False,
            "is_injectable": False,
            "prescription_required": False,
            "recalled": False,
            "verified_clinic": False,
            "today": self.today,
            "policy": self.policy,
        }

    def evaluate(self, **overrides):
        return evaluate_medicine_safety(**(self.item | overrides))

    def test_expiry_status_is_red_amber_review_or_green_by_threshold(self):
        self.assertEqual(cabinet_expiry_status(date(2026, 12, 6), self.today), "Expired")
        self.assertEqual(cabinet_expiry_status(date(2027, 3, 7), self.today), "Expiring soon")
        self.assertEqual(cabinet_expiry_status(date(2027, 6, 7), self.today), "Review")
        self.assertEqual(cabinet_expiry_status(date(2027, 6, 8), self.today), "OK")

    def test_expiry_reminders_cover_the_30_and_7_day_windows_only(self):
        self.assertEqual(
            cabinet_expiry_reminder(date(2027, 1, 6), self.today),
            {"code": "expiry_30_day", "window_days": 30, "days_remaining": 30},
        )
        self.assertEqual(
            cabinet_expiry_reminder(date(2026, 12, 14), self.today),
            {"code": "expiry_7_day", "window_days": 7, "days_remaining": 7},
        )
        self.assertEqual(
            cabinet_expiry_reminder(date(2026, 12, 15), self.today),
            {"code": "expiry_30_day", "window_days": 30, "days_remaining": 8},
        )
        self.assertEqual(
            cabinet_expiry_reminder(self.today, self.today),
            {"code": "expiry_7_day", "window_days": 7, "days_remaining": 0},
        )
        self.assertIsNone(cabinet_expiry_reminder(date(2027, 1, 7), self.today))
        self.assertIsNone(cabinet_expiry_reminder(date(2026, 12, 6), self.today))

    def test_cabinet_response_adds_reminder_without_changing_safety_check(self):
        item = SimpleNamespace(
            id=5,
            medicine_name="Demo medicine",
            strength="250 mg",
            expiry_date="2027-01-06",
            quantity=1,
            pack_condition="sealed",
            storage_type="ambient",
            batch_number=None,
            is_controlled=False,
            is_injectable=False,
            prescription_required=False,
        )

        response = _cabinet_item_response(
            item,
            self.today,
            SafetyPolicy(country_code="IN", allow_listings=False),
        )

        self.assertEqual(
            response["expiry_reminder"],
            {"code": "expiry_30_day", "window_days": 30, "days_remaining": 30},
        )
        self.assertIn("safety_check", response)

    def test_opened_expired_and_under_threshold_items_are_blocked(self):
        opened = self.evaluate(pack_condition="opened")
        expired = self.evaluate(expiry_date=date(2026, 12, 6))
        too_soon = self.evaluate(expiry_date=date(2027, 3, 6))

        self.assertFalse(opened["can_list"])
        self.assertIn("opened_pack", {reason["code"] for reason in opened["blocking_reasons"]})
        self.assertTrue(any(reason["code"] == "safe_disposal" for reason in opened["notices"]))
        self.assertIn("expired", {reason["code"] for reason in expired["blocking_reasons"]})
        self.assertIn("expiry_too_soon", {reason["code"] for reason in too_soon["blocking_reasons"]})

    def test_refrigerated_controlled_and_injectable_need_verified_clinic(self):
        restricted = self.evaluate(
            storage_type="refrigerated",
            is_controlled=True,
            is_injectable=True,
        )
        clinic = self.evaluate(
            storage_type="refrigerated",
            is_controlled=True,
            is_injectable=True,
            verified_clinic=True,
        )

        self.assertFalse(restricted["can_list"])
        self.assertTrue(clinic["can_list"])

    def test_prescription_requires_pharmacist_confirmation_before_handover(self):
        result = self.evaluate(prescription_required=True)

        self.assertTrue(result["can_list"])
        self.assertTrue(result["requires_pharmacist_confirmation"])
        self.assertIn(
            "pharmacist_confirmation_required",
            {notice["code"] for notice in result["notices"]},
        )

    def test_unknown_recall_status_and_country_policy_fail_closed(self):
        no_recall_source = self.evaluate(recalled=None)
        recalled = self.evaluate(recalled=True)
        disabled_country = self.evaluate(
            policy=SafetyPolicy(country_code="IN", allow_listings=False),
        )

        self.assertFalse(no_recall_source["can_list"])
        self.assertIn("recall_check_unavailable", {reason["code"] for reason in no_recall_source["blocking_reasons"]})
        self.assertIn("recalled_batch", {reason["code"] for reason in recalled["blocking_reasons"]})
        self.assertFalse(disabled_country["can_list"])
        self.assertIn("country_policy_disabled", {reason["code"] for reason in disabled_country["blocking_reasons"]})

    def test_expiry_threshold_is_configurable_and_inclusive_at_boundary(self):
        policy = SafetyPolicy(country_code="IN", allow_listings=True, minimum_days_to_expiry=120)
        too_soon = self.evaluate(expiry_date=date(2027, 4, 5), policy=policy)
        boundary = self.evaluate(expiry_date=date(2027, 4, 6), policy=policy)

        self.assertIn("expiry_too_soon", {reason["code"] for reason in too_soon["blocking_reasons"]})
        self.assertTrue(boundary["can_list"])

    def test_expiry_month_input_is_normalized_to_month_end_and_iso_remains_supported(self):
        self.assertEqual(normalize_expiry_date("02/2028"), "2028-02-29")
        self.assertEqual(normalize_expiry_date("08/2027"), "2027-08-31")
        self.assertEqual(normalize_expiry_date("2027-08-15"), "2027-08-15")
        with self.assertRaises(ValueError):
            normalize_expiry_date("13/2027")


if __name__ == "__main__":
    unittest.main()

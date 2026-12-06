from datetime import datetime, timezone
import unittest

from app.main import _dose_status, _estimate_refill_days


class MedicationReminderTests(unittest.TestCase):
    def test_dose_status_is_taken_before_time(self):
        now = datetime(2026, 12, 8, 7, 0, tzinfo=timezone.utc)
        self.assertEqual(_dose_status("09:00", now, True), "Taken")

    def test_due_now_and_upcoming_statuses(self):
        now_due = datetime(2026, 12, 8, 9, 1, tzinfo=timezone.utc)
        now_upcoming = datetime(2026, 12, 8, 8, 59, tzinfo=timezone.utc)
        self.assertEqual(_dose_status("09:00", now_due, False), "Due now")
        self.assertEqual(_dose_status("09:00", now_upcoming, False), "Upcoming")

    def test_refill_estimate_is_code_only(self):
        self.assertEqual(_estimate_refill_days(30, 2), 15)
        self.assertEqual(_estimate_refill_days(1, 3), 0)
        self.assertEqual(_estimate_refill_days(0, 3), 0)


if __name__ == "__main__":
    unittest.main()

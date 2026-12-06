import unittest
from datetime import date

from app.main import _cabinet_status, _numeric_status


class MedicalReportStatusTests(unittest.TestCase):
    def test_below_and_above_range(self):
        self.assertEqual(_numeric_status("3.9", "4.0-11.0"), "below")
        self.assertEqual(_numeric_status("12.1", "4.0-11.0"), "above")

    def test_in_range_and_unclear(self):
        self.assertEqual(_numeric_status("7.5", "4.0-11.0"), "in_range")
        self.assertIsNone(_numeric_status("not reported", "4.0-11.0"))
        self.assertIsNone(_numeric_status("7.5", None))


class MedicineCabinetStatusTests(unittest.TestCase):
    def test_expiry_statuses(self):
        today = date(2026, 12, 11)
        self.assertEqual(_cabinet_status("2026-12-10", today), "Expired")
        self.assertEqual(_cabinet_status("2027-01-10", today), "Expires soon")
        self.assertEqual(_cabinet_status("2027-12-11", today), "OK")


if __name__ == "__main__":
    unittest.main()

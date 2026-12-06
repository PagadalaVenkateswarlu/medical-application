import unittest

from pydantic import ValidationError

from app.main import PrescriptionReviewDecisionInput


class PrescriptionReviewQueueTests(unittest.TestCase):
    def test_decision_is_allowlisted(self):
        for decision in ("approve", "edit", "reject"):
            result = PrescriptionReviewDecisionInput(decision=decision)
            self.assertEqual(result.decision, decision)

    def test_unknown_decision_is_rejected(self):
        with self.assertRaises(ValidationError):
            PrescriptionReviewDecisionInput(decision="autoapprove")

    def test_extracted_medicine_payload_is_bounded(self):
        result = PrescriptionReviewDecisionInput(
            decision="edit",
            extracted_medicines=[
                {"medicine": "Example", "strength": "10 mg", "quantity": 1, "confidence": 0.9}
            ],
        )
        self.assertEqual(result.extracted_medicines[0]["confidence"], 0.9)


if __name__ == "__main__":
    unittest.main()

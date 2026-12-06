import unittest

from app.models import AIChatHistory


class AIChatHistoryTests(unittest.TestCase):
    def test_history_model_never_has_prompt_field(self):
        columns = set(AIChatHistory.__table__.columns.keys())
        self.assertIn("reply", columns)
        self.assertIn("why", columns)
        self.assertIn("product_ids", columns)
        self.assertNotIn("raw_prompt", columns)
        self.assertNotIn("symptoms", columns)


if __name__ == "__main__":
    unittest.main()

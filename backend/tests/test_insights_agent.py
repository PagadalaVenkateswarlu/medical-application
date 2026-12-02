import unittest

from app.AI.Agentic.insights_agent import build_insights


class InsightsAgentTests(unittest.TestCase):
    def test_empty_inventory_returns_setup_observation(self):
        self.assertEqual(build_insights([])[0]["kind"], "inventory")

    def test_sales_and_stock_observations_are_explainable(self):
        insights = build_insights(
            [
                {"name": "Paracetamol", "units_sold": 50, "stock": 10},
                {"name": "Vitamin C", "units_sold": 2, "stock": 0},
            ]
        )

        self.assertEqual(len(insights), 3)
        self.assertIn("Paracetamol", insights[0]["title"])
        self.assertIn("Vitamin C", insights[1]["title"])
        self.assertIn("1 out of stock; 1 at 20 units", insights[2]["detail"])


if __name__ == "__main__":
    unittest.main()

"""Rule-based inventory observations; this module does not provide medical advice."""

from collections.abc import Mapping, Sequence


def build_insights(medicines: Sequence[Mapping[str, object]]) -> list[dict[str, str]]:
    """Create explainable sales and stock observations from medicine records."""
    if not medicines:
        return [
            {
                "kind": "inventory",
                "title": "Add medicines to get started",
                "detail": "Inventory observations will appear after your store has medicine records.",
            }
        ]

    insights: list[dict[str, str]] = []
    best_seller = max(medicines, key=lambda item: int(item.get("units_sold", 0) or 0))
    slowest_seller = min(medicines, key=lambda item: int(item.get("units_sold", 0) or 0))
    out_of_stock = [
        item for item in medicines if int(item.get("stock", 0) or 0) == 0
    ]
    low_stock = [
        item
        for item in medicines
        if 0 < int(item.get("stock", 0) or 0) <= 20
    ]

    insights.append(
        {
            "kind": "sales",
            "title": f"{best_seller['name']} is your top seller",
            "detail": (
                f"{int(best_seller.get('units_sold', 0) or 0)} units sold in the "
                "recorded period. Consider reviewing its stock before reordering."
            ),
        }
    )
    insights.append(
        {
            "kind": "sales",
            "title": f"{slowest_seller['name']} has the fewest recorded sales",
            "detail": (
                f"{int(slowest_seller.get('units_sold', 0) or 0)} units sold in the "
                "recorded period. Review demand and expiry dates before purchasing."
            ),
        }
    )
    if out_of_stock or low_stock:
        insights.append(
            {
                "kind": "stock",
                "title": f"{len(out_of_stock) + len(low_stock)} medicines may need restocking",
                "detail": (
                    f"{len(out_of_stock)} out of stock; {len(low_stock)} at 20 units "
                    "or fewer. Confirm current demand before placing orders."
                ),
            }
        )
    return insights

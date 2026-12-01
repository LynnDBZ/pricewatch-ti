import asyncio

from pricewatch.cli import _refresh_saved_searches_async
from pricewatch.core.config import Settings, StoreCfg
from pricewatch.core.models import Item
from pricewatch.core.storage import Database
from pricewatch.scrapers import StoreSearchResult


class _FakeSearchScraper:
    def __init__(self, items_by_store: dict[str, list[Item]]):
        self.items_by_store = items_by_store
        self.queries: list[str] = []

    async def search_all_stream(self, stores, parsed, **_kwargs):
        self.queries.append(parsed.raw)
        for s in stores:
            yield StoreSearchResult(
                store=s.name,
                items=self.items_by_store.get(s.name, []),
                elapsed_ms=15,
                query_used=parsed.core_query,
            )


def test_saved_search_queries_filters_pagination_and_orders_by_hits():
    db = Database(":memory:")
    db.save_daily_search("all:laptop lenovo", "2026-11-28", {"query": {"raw": "laptop lenovo"}, "total": 1})
    db.save_daily_search("all:laptop lenovo", "2026-11-28", {"query": {"raw": "laptop lenovo"}, "total": 1})
    db.save_daily_search("all:laptop lenovo:off50", "2026-11-28", {"query": {"raw": "laptop lenovo"}, "total": 1})
    db.save_daily_search("celulares:iphone 15", "2026-11-29", {"query": {"raw": "iphone 15", "category": "celulares"}, "total": 2})

    queries = db.saved_search_queries(limit=10)
    assert [q["raw"] for q in queries] == ["laptop lenovo", "iphone 15"]
    assert queries[0]["hits"] == 2
    assert queries[1]["category"] == "celulares"


def test_refresh_saved_searches_updates_cache_without_inflating_hits():
    db = Database(":memory:")
    db.save_daily_search(
        "all:laptop lenovo",
        "2026-11-28",
        {"query": {"raw": "laptop lenovo", "category": "all"}, "total": 1, "items": []},
    )
    st = Settings(
        db_path=":memory:",
        drop_threshold=5.0,
        window_days=30,
        request_delay=0.0,
        model="gemini-3.5-flash-lite",
    )
    stores = [StoreCfg(name="Coolbox", start_url="https://coolbox.test/laptops", type="vtex_api")]
    scraper = _FakeSearchScraper({
        "Coolbox": [
            Item("Coolbox", "Laptop Lenovo IdeaPad 15", "https://coolbox.test/lenovo-1", 2199.0, "PEN"),
        ]
    })

    collected = asyncio.run(
        _refresh_saved_searches_async(
            db,
            stores,
            st,
            "2026-12-01",
            limit=10,
            use_llm=False,
            scraper=scraper,
        )
    )

    assert len(collected) == 1
    assert collected[0].price == 2199.0
    # hits must remain 1 (refresh does not inflate user popularity)
    assert db.saved_search_queries(limit=5)[0]["hits"] == 1
    refreshed = db.get_daily_search("all:laptop lenovo", "2026-12-01")
    assert refreshed is not None
    assert refreshed["total"] == 1
    assert refreshed["items"][0]["price"] == 2199.0

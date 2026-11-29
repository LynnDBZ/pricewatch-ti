import json

from fastapi.testclient import TestClient

from pricewatch.api import create_app
from pricewatch.core.cache import CacheBackend
from pricewatch.core.config import Settings, StoreCfg
from pricewatch.core.models import Item
from pricewatch.core.storage import Database
from pricewatch.scrapers import StoreSearchResult, build_search_url


class FakeAsyncScraper:
    def __init__(self, items_by_store: dict[str, list[Item]]):
        self.items_by_store = items_by_store
        self.calls = 0

    async def search_all_stream(self, stores, parsed, timeout=4.0):
        self.calls += 1
        for s in stores:
            yield StoreSearchResult(
                store=s.name,
                items=self.items_by_store.get(s.name, []),
                elapsed_ms=42,
                query_used=parsed.core_query,
            )

    async def close(self):
        pass


def _make_test_app():
    db = Database(":memory:")
    db.save([
        Item("Falabella", "Laptop Asus ROG Strix G16", "https://f.test/1", 7000.0, "PEN"),
        Item("Ripley", "Laptop Lenovo IdeaPad", "https://r.test/2", 2200.0, "PEN"),
    ], "2026-11-28")
    db.save([
        Item("Falabella", "Laptop Asus ROG Strix G16", "https://f.test/1", 6300.0, "PEN"),
        Item("Ripley", "Laptop Lenovo IdeaPad", "https://r.test/2", 2200.0, "PEN"),
    ], "2026-11-29")

    stores = [
        StoreCfg(
            name="Falabella",
            start_url="https://www.falabella.com.pe/falabella-pe/category/cat40712/Laptops",
            search_url="https://www.falabella.com.pe/falabella-pe/search?Ntt={query}",
            type="next_falabella",
            currency="PEN",
        ),
        StoreCfg(
            name="Promart",
            start_url="https://www.promart.pe/tecnologia/laptops?PS=1",
            type="vtex_api",
            currency="PEN",
        ),
    ]
    fake_scraper = FakeAsyncScraper({
        "Falabella": [
            Item(
                "Falabella",
                "Laptop Asus ROG Strix G16 Core Ultra 9 16GB 1TB RTX 5070 8GB Windows 11",
                "https://f.test/live1",
                6999.0,
                "PEN",
            )
        ],
        "Promart": [
            Item(
                "Promart",
                "Laptop Asus ROG Strix G16 Core Ultra 9 16GB 1TB RTX 4060",
                "https://p.test/live2",
                5999.0,
                "PEN",
            )
        ],
    })
    st = Settings(
        db_path=":memory:",
        drop_threshold=5.0,
        window_days=30,
        request_delay=0.0,
        model="claude-haiku-5-5",
        admin_token="secret-token",
    )
    cache = CacheBackend()
    return create_app(settings=st, db=db, cache=cache, stores=stores, scraper=fake_scraper), fake_scraper


def test_build_search_url():
    vtex = StoreCfg(name="Promart", start_url="https://www.promart.pe/x", type="vtex_api")
    assert build_search_url(vtex, "rog strix g16") == (
        "https://www.promart.pe/api/catalog_system/pub/products/search"
        "?ft=rog%20strix%20g16&_from=0&_to=24"
    )
    ripley = StoreCfg(
        name="Ripley",
        start_url="https://simple.ripley.com.pe/tecnologia/computacion/laptops",
        search_url="https://simple.ripley.com.pe/search/{query}",
        type="next_ripley",
    )
    assert build_search_url(ripley, "rog strix") == "https://simple.ripley.com.pe/search/rog%20strix"


def test_api_catalog_drops_and_live_search():
    app, fake_scraper = _make_test_app()
    with TestClient(app) as client:
        h = client.get("/health").json()
        assert h["status"] == "ok" and h["db_backend"] == "sqlite"

        prods = client.get("/api/products?q=ROG").json()
        assert prods["total"] == 1
        assert prods["items"][0]["latest_price"] == 6300.0
        assert prods["items"][0]["change_pct"] == -10.0

        detail = client.get(f"/api/products/{prods['items'][0]['id']}").json()
        assert len(detail["series"]) == 2

        drops = client.get("/api/drops").json()
        assert drops["facts"]["drops_total"] == 1

        q = "Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11"
        r1 = client.get("/api/search", params={"q": q}).json()
        assert r1["cached"] is False
        assert r1["query"]["core_query"] == "rog strix g16"
        assert r1["items"][0]["match_tier"] == "exact"

        r2 = client.get("/api/search", params={"q": q}).json()
        assert r2["cached"] is True
        assert fake_scraper.calls == 1

        assert client.post("/api/scrape/run").status_code == 401


def test_api_search_sse_stream():
    app, _ = _make_test_app()
    with TestClient(app) as client:
        with client.stream("GET", "/api/search/stream", params={"q": "ROG Strix G16 RTX 5070"}) as resp:
            assert resp.status_code == 200
            body = "".join(resp.iter_text())
        assert "event: parsed" in body
        assert "event: store_result" in body
        assert "event: done" in body
        events = [line for line in body.splitlines() if line.startswith("data: ")]
        parsed_ev = json.loads(events[0].removeprefix("data: "))
        assert parsed_ev["query"]["core_query"] == "rog strix g16"

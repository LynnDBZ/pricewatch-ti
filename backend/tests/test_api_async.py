import json

from fastapi.testclient import TestClient

from pricewatch.api import create_app
from pricewatch.core.cache import CacheBackend
from pricewatch.core.config import Settings, StoreCfg
from pricewatch.core.models import Item
from pricewatch.core.storage import Database
from pricewatch.scrapers import StoreSearchResult, build_search_url, parse_serper_shopping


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


def test_parse_serper_shopping():
    sample = {
        "shopping": [
            {
                "title": "Laptop Gamer Asus ROG Strix G16 Ultra 9 16GB 1TB RTX 5070",
                "source": "Falabella Perú",
                "link": "https://www.falabella.com.pe/falabella-pe/product/123",
                "price": "S/ 8,999.00",
                "imageUrl": "https://img.test/1.jpg",
                "delivery": "Envío gratis",
            },
            {
                "title": "Laptop Asus ROG Strix G16 RTX 4060",
                "source": "Ripley",
                "link": "https://simple.ripley.com.pe/laptop-456",
                "price": "S/ 6,499.00",
            },
        ]
    }
    items = parse_serper_shopping(sample)
    assert len(items) == 2
    assert items[0].store == "Falabella (Shopping)"
    assert items[0].price == 8999.0
    assert items[0].raw_specs and "Envío gratis" in items[0].raw_specs
    assert items[1].store == "Ripley (Shopping)"
    assert items[1].price == 6499.0


def test_daily_search_cache_refreshes_on_new_day_and_saves_history(monkeypatch):
    app, fake_scraper = _make_test_app()
    q = "Laptop ROG Strix G16 RTX 5070"
    from pricewatch.services.matcher import parse_query

    q_norm = parse_query(q).normalized

    with TestClient(app) as client:
        # Simular caché de ayer
        monkeypatch.setattr("pricewatch.api.routes.search._today_lima", lambda: "2026-11-28")
        r_yesterday = client.get("/api/search", params={"q": q}).json()
        assert r_yesterday["cached"] is False
        assert fake_scraper.calls == 1

        # Hoy debe ignorar el caché de ayer, volver a consultar y guardar historial del nuevo día
        monkeypatch.setattr("pricewatch.api.routes.search._today_lima", lambda: "2026-11-29")
        r_today = client.get("/api/search", params={"q": q}).json()
        assert r_today["cached"] is False
        assert fake_scraper.calls == 2

        # Segunda búsqueda hoy sí debe usar el caché sin llamar al scraper
        r_today_again = client.get("/api/search", params={"q": q}).json()
        assert r_today_again["cached"] is True
        assert fake_scraper.calls == 2

        # El historial en BD debe tener precios guardados para ambos días
        catalog = client.get("/api/products", params={"q": "RTX 5070"}).json()
        assert catalog["total"] == 1
        assert len(catalog["items"][0]["series"]) == 2
        assert app.state.db.get_daily_search(f"all:{q_norm}", "2026-11-29") is not None


def test_products_history_by_urls():
    app, _ = _make_test_app()
    with TestClient(app) as client:
        res = client.post("/api/products/history", json={"urls": ["https://f.test/1", "https://nope.test/x"]})
        assert res.status_code == 200
        series = res.json()["series"]
        assert len(series) == 1
        assert series[0]["store"] == "Falabella"
        assert len(series[0]["series"]) == 2


def test_recent_searches_and_category_filter():
    app, _ = _make_test_app()
    with TestClient(app) as client:
        r = client.get("/api/search", params={"q": "ROG Strix", "category": "monitor"})
        assert r.status_code == 200
        # Los items del fake_scraper son laptops, así que filtrando por monitor debe dar 0
        assert r.json()["total"] == 0

        r2 = client.get("/api/search", params={"q": "ROG Strix", "category": "laptop"})
        assert r2.status_code == 200
        assert r2.json()["total"] == 2

        recent = client.get("/api/search/recent").json()["items"]
        assert len(recent) >= 1
        assert recent[0]["query"] == "ROG Strix"


def test_build_search_url_pagination_for_vtex_and_html():
    vtex_cfg = StoreCfg(name="Promart", start_url="https://www.promart.pe/tec/laptops", type="vtex_api")
    assert build_search_url(vtex_cfg, "redmi watch 5", offset=0) == (
        "https://www.promart.pe/api/catalog_system/pub/products/search?ft=redmi%20watch%205&_from=0&_to=24"
    )
    assert build_search_url(vtex_cfg, "redmi watch 5", offset=25) == (
        "https://www.promart.pe/api/catalog_system/pub/products/search?ft=redmi%20watch%205&_from=25&_to=49"
    )
    assert build_search_url(vtex_cfg, "redmi watch 5", offset=2500) is None

    html_cfg = StoreCfg(
        name="Falabella",
        start_url="https://www.falabella.com.pe/falabella-pe/category/cat40712/Laptops",
        search_url="https://www.falabella.com.pe/falabella-pe/search?Ntt={query}",
        type="next_falabella",
    )
    assert "page=2" in (build_search_url(html_cfg, "laptop", offset=25) or "")

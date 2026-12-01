from pathlib import Path

import pytest

from pricewatch.core.config import StoreCfg
from pricewatch.scrapers import (
    Scraper,
    parse_page,
    parse_price,
    parse_vtex,
    ripley_slug,
    with_page,
)

FIX = Path(__file__).parent / "fixtures"
FIXTURE = FIX / "laptops.html"
CAT = r"^(laptops?|notebooks?|ultrabooks?|macbooks?|chromebooks?|port[aá]tiles?)\b"


@pytest.mark.parametrize("text,expected", [
    ("$295.99", 295.99),
    ("$1,299.00", 1299.0),
    ("S/ 2,499.00", 2499.0),
    ("S/ 2.499,00", 2499.0),
    ("1 299,50", 1299.5),
    ("USD 2.499", 2499.0),
    ("899", 899.0),
])
def test_parse_price(text, expected):
    assert parse_price(text) == expected


def test_parse_price_invalid():
    with pytest.raises(ValueError):
        parse_price("agotado")


def test_parse_html_extracts_products_and_next_page():
    cfg = StoreCfg(
        name="HTML Test",
        start_url="https://webscraper.io/test-sites/e-commerce/static/computers/laptops",
        currency="USD",
        selectors={
            "item": "div.thumbnail",
            "name": "a.title",
            "name_attr": "title",
            "price": ".price",
            "link": "a.title",
            "image": "img",
            "next": "a[rel='next'], a.next",
        },
    )
    items, nxt = parse_page(FIXTURE.read_text(encoding="utf-8"), cfg.start_url, cfg)
    assert len(items) == 6
    first = items[0]
    assert first.name == "Asus VivoBook X441NA-GA190"
    assert first.price == 295.99
    assert first.url.startswith("https://webscraper.io/test-sites")
    assert nxt and nxt.endswith("?page=2")


def _cfg(name, type_, url):
    return StoreCfg(name=name, start_url=url, currency="PEN", type=type_, min_price=500,
                    category_regex=CAT if type_ == "vtex_api" else None)


def test_falabella_and_sodimac_next_data():
    for fixture, url in [("falabella.html", "https://www.falabella.com.pe/falabella-pe/search?Ntt=laptops"),
                         ("sodimac.html", "https://www.sodimac.com.pe/sodimac-pe/lista/cat40712/Laptops")]:
        items, _ = parse_page((FIX / fixture).read_text(encoding="utf-8"), url,
                              _cfg("X", "next_falabella", url))
        assert len(items) == 5
        assert all(i.price >= 500 and i.currency == "PEN" and i.url.startswith("https://") for i in items)
    first, _ = parse_page((FIX / "falabella.html").read_text(encoding="utf-8"), "https://www.falabella.com.pe/",
                          _cfg("F", "next_falabella", "https://www.falabella.com.pe/"))
    assert first[0].price == 2999.0


def test_ripley_prices_and_links():
    url = "https://simple.ripley.com.pe/tecnologia/computacion/laptops"
    items, _ = parse_page((FIX / "ripley.html").read_text(encoding="utf-8"), url,
                          _cfg("Ripley", "next_ripley", url))
    assert len(items) == 5 and items[0].price == 2199.0
    assert all(i.url.startswith("https://simple.ripley.com.pe/") and "?" not in i.url for i in items)


def test_vtex_skips_unavailable_and_resolves_links():
    import json
    data = json.loads((FIX / "vtex_products.json").read_text(encoding="utf-8"))
    cfg = _cfg("Promart", "vtex_api", "https://www.promart.pe/x")
    items = parse_vtex(data, "https://www.promart.pe", cfg)
    assert [i.name for i in items] == ["Laptop Lenovo V15 G5 Intel Core i3 8GB 256GB SSD",
                                       "MacBook Air 13 M5"]
    assert items[0].url == "https://www.promart.pe/laptop-lenovo-v15-g5/p"


def test_with_page():
    assert with_page("https://a.pe/search?Ntt=laptops", 2) == "https://a.pe/search?Ntt=laptops&page=2"
    assert with_page("https://a.pe/lista/Laptops", 3) == "https://a.pe/lista/Laptops?page=3"


class _Resp:
    def __init__(self, text="", url="", data=None):
        self.text, self.url, self._data = text, url, data

    def raise_for_status(self):
        pass

    def json(self):
        return self._data


def _scraper(monkeypatch, responder):
    sc = Scraper(delay=0)
    monkeypatch.setattr(sc, "allowed", lambda url: True)
    monkeypatch.setattr(sc.session, "get", lambda url, timeout=0: responder(url))
    return sc


def test_scrape_store_paginates_and_stops_on_empty_page(monkeypatch):
    start = "https://www.falabella.com.pe/falabella-pe/search?Ntt=laptops"
    page1 = (FIX / "falabella.html").read_text(encoding="utf-8")
    empty = '<script id="__NEXT_DATA__">{"props":{"pageProps":{"results":[]}}}</script>'
    seen = []

    def responder(url):
        seen.append(url)
        return _Resp(page1 if "page=" not in url else empty, url)

    sc = _scraper(monkeypatch, responder)
    cfg = _cfg("Falabella", "next_falabella", start)
    cfg.max_pages = 5
    items = sc.scrape_store(cfg)
    assert len(items) == 5
    assert seen == [start, start + "&page=2"]


def test_scrape_store_vtex_filters_accessories(monkeypatch):
    import json
    data = json.loads((FIX / "vtex_products.json").read_text(encoding="utf-8"))
    sc = _scraper(monkeypatch, lambda url: _Resp(data=data))
    cfg = _cfg("Promart", "vtex_api", "https://www.promart.pe/tecnologia/laptops?PS=1")
    items = sc.scrape_store(cfg)
    assert [i.price for i in items] == [1849.0, 5799.0]


def test_ripley_builds_missing_links_with_site_pattern():
    import re

    url = "https://simple.ripley.com.pe/tecnologia/computacion/laptops"
    html = (FIX / "ripley.html").read_text(encoding="utf-8")
    real, _ = parse_page(html, url, _cfg("Ripley", "next_ripley", url))
    no_links = re.sub(r'<a class="product-link"[^>]*>x</a>', "", html)
    built, _ = parse_page(no_links, url, _cfg("Ripley", "next_ripley", url))
    assert [i.url for i in built] == [i.url for i in real]
    assert ripley_slug("LAPTOP ACER ASPIRE LITE AMD RYZEN 5 8GB RAM 512GB SSD 15.6”") == \
        "laptop-acer-aspire-lite-amd-ryzen-5-8gb-ram-512gb-ssd-156"


def test_vtex_extracts_list_price_and_card_teaser():
    sample = [{
        "productName": "Laptop Gamer ASUS ROG Strix G16",
        "link": "/laptop-rog/p",
        "categories": ["/Computo/Laptops/"],
        "items": [{
            "images": [{"imageUrl": "https://img.test/1.jpg"}],
            "sellers": [{
                "commertialOffer": {
                    "Price": 4799.0,
                    "ListPrice": 6099.0,
                    "PriceWithoutDiscount": 6099.0,
                    "AvailableQuantity": 5,
                    "PromotionTeasers": [{
                        "Name": "TARJETA OH - PVEA",
                        "Conditions": {"Parameters": [{"Name": "PaymentMethodId", "Value": "210"}]},
                        "Effects": {"Parameters": [
                            {"Name": "PromotionalPriceTableItemsDiscount", "Value": "1500.00"}
                        ]},
                    }],
                }
            }],
        }],
    }]
    cfg = _cfg("PlazaVea", "vtex_api", "https://www.plazavea.com.pe/x")
    items = parse_vtex(sample, "https://www.plazavea.com.pe", cfg)
    assert len(items) == 1
    assert items[0].price == 4799.0
    assert items[0].list_price == 6099.0
    assert items[0].card_price == 4599.0
    assert items[0].card_name == "Tarjeta Oh!"


def test_vtex_skips_non_public_sales_channel_and_unavailable_sellers():
    sample = [
        {
            "productName": "TABLET SAMSUNG GALAXY TAB S9 PROMART SC2",
            "link": "/tablet-samsung-tab-s9-sc2/p",
            "categories": ["/Tecnologia/Tablets/"],
            "items": [{
                "images": [{"imageUrl": "https://img.test/s9.jpg"}],
                "sellers": [
                    {
                        "sellerId": "COMPRAFACILUSA",
                        "sellerName": "COMPRAFACIL USA",
                        "addToCartLink": "https://www.promart.pe/checkout/cart/add?sku=1&seller=COMPRAFACILUSA&sc=2",
                        "commertialOffer": {"Price": 4479.0, "AvailableQuantity": 20, "IsAvailable": True},
                    },
                    {
                        "sellerId": "1",
                        "sellerName": "Promart",
                        "addToCartLink": "https://www.promart.pe/checkout/cart/add?sku=1&seller=1&sc=1",
                        "commertialOffer": {"Price": 0.0, "AvailableQuantity": 0, "IsAvailable": False},
                    },
                ],
            }],
        },
        {
            "productName": "TABLET SAMSUNG GALAXY TAB S9 OECHSLE SC1",
            "link": "/tablet-samsung-tab-s9-sc1/p",
            "categories": ["/Tecnologia/Tablets/"],
            "items": [{
                "images": [{"imageUrl": "https://img.test/s9-ok.jpg"}],
                "sellers": [
                    {
                        "sellerId": "COMPRAFACILUSA",
                        "sellerName": "COMPRAFACIL USA",
                        "addToCartLink": "https://www.oechsle.pe/checkout/cart/add?sku=2&seller=COMPRAFACILUSA&sc=1",
                        "commertialOffer": {"Price": 4479.0, "AvailableQuantity": 20, "IsAvailable": True},
                    },
                ],
            }],
        },
    ]
    cfg = _cfg("Oechsle", "vtex_api", "https://www.oechsle.pe/x")
    items = parse_vtex(sample, "https://www.oechsle.pe", cfg, apply_category_filter=False)
    assert [it.name for it in items] == ["TABLET SAMSUNG GALAXY TAB S9 OECHSLE SC1"]

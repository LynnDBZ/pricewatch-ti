import asyncio
import json

from fastapi.testclient import TestClient

from pricewatch.api import create_app
from pricewatch.core.cache import CacheBackend
from pricewatch.core.config import Settings
from pricewatch.core.storage import Database
from pricewatch.services.chat import ask_search_assistant

SAMPLE_PRODUCTS = [
    {
        "key": "k-1",
        "name": "Monitor Samsung Odyssey G5 27 QHD",
        "store": "Falabella",
        "url": "https://f.test/g5",
        "image": "https://f.test/g5.jpg",
        "price": 899.0,
        "list_price": 1199.0,
        "card_price": 849.0,
        "card_name": "CMR",
        "currency": "PEN",
        "stores_count": 2,
        "tier": "exact",
        "specs": {"attributes": {"Pantalla": "27 QHD 165Hz"}},
    },
    {
        "key": "k-2",
        "name": "Monitor LG UltraGear 24 Full HD",
        "store": "Promart",
        "url": "https://p.test/lg",
        "image": "https://p.test/lg.jpg",
        "price": 599.0,
        "list_price": 749.0,
        "card_price": None,
        "card_name": None,
        "currency": "PEN",
        "stores_count": 1,
        "tier": "similar",
        "specs": {"attributes": {"Pantalla": "24 FHD 144Hz"}},
    },
]


def test_chat_enriches_idx_and_discards_invalid_refs(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    payload = {
        "answer": "El LG UltraGear 24 (idx 1) es el más barato y el Samsung Odyssey G5 (idx 0) sube a QHD.",
        "blocks": [
            {
                "type": "cards",
                "title": "Opciones destacadas",
                "items": [
                    {"idx": 1, "badge": "Menor precio", "reason": "S/ 599 en Promart"},
                    {"idx": 99, "badge": "Inventado", "reason": "Debe descartarse"},
                ],
            },
            {
                "type": "chart",
                "title": "Precios reales",
                "bars": [
                    {"idx": 0, "label": "Samsung G5", "price": 12.0},
                    {"idx": 1, "label": "LG 24", "price": 9.0},
                ],
            },
            {
                "type": "diagram",
                "title": "Cómo elegir",
                "root": "¿Resolución o ahorro?",
                "branches": [
                    {"criteria": "Ahorro", "choice": "LG 24", "idx": 1},
                    {"criteria": "QHD", "choice": "Samsung G5", "idx": 0},
                ],
            },
        ],
    }

    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps(payload),
    )

    res = asyncio.run(
        ask_search_assistant(
            question="¿Cuál me conviene por precio?",
            products=SAMPLE_PRODUCTS,
            query="monitor gamer",
            model="gemini-3.1-flash-lite-preview",
        )
    )

    assert "LG UltraGear" in res["answer"]
    assert "(idx" not in res["answer"].lower()
    cards_blk = next(b for b in res["blocks"] if b["type"] == "cards")
    assert len(cards_blk["items"]) == 1
    assert cards_blk["items"][0]["url"] == "https://p.test/lg"
    assert cards_blk["items"][0]["image"] == "https://p.test/lg.jpg"

    chart_blk = next(b for b in res["blocks"] if b["type"] == "chart")
    assert chart_blk["bars"][0]["price"] == 899.0
    assert chart_blk["bars"][0]["card_price"] == 849.0

    diag_blk = next(b for b in res["blocks"] if b["type"] == "diagram")
    assert len(diag_blk["branches"]) == 2
    assert diag_blk["branches"][0]["url"] == "https://p.test/lg"


def test_chat_fallback_when_no_api_key_or_invalid_json(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    res_no_key = asyncio.run(
        ask_search_assistant(
            question="Resume",
            products=SAMPLE_PRODUCTS,
            query="monitor",
            model="gemini-3.1-flash-lite-preview",
        )
    )
    assert res_no_key["blocks"]
    assert any(b["type"] == "chart" for b in res_no_key["blocks"])

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: "respuesta no json",
    )
    res_bad = asyncio.run(
        ask_search_assistant(
            question="Resume",
            products=SAMPLE_PRODUCTS,
            query="monitor",
            model="gemini-3.1-flash-lite-preview",
        )
    )
    assert any(b["type"] == "cards" for b in res_bad["blocks"])


def test_chat_endpoint_returns_visual_blocks(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps({
            "answer": "Comparativa lista.",
            "blocks": [
                {
                    "type": "table",
                    "title": "Specs",
                    "headers": ["Modelo", "Tienda", "Precio"],
                    "rows": [["Samsung G5", "Falabella", "S/ 899.00"]],
                }
            ],
        }),
    )

    st = Settings(
        db_path=":memory:",
        drop_threshold=5.0,
        window_days=30,
        request_delay=0.0,
        model="gemini-3.1-flash-lite-preview",
    )
    app = create_app(
        settings=st,
        db=Database(":memory:"),
        cache=CacheBackend(),
        stores=[],
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/search/chat",
            json={
                "question": "Hazme una tabla",
                "query": "monitor",
                "products": SAMPLE_PRODUCTS,
            },
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["answer"] == "Comparativa lista."
    assert body["blocks"][0]["type"] == "table"


def test_chat_returns_suggestions_when_off_list_or_empty_products(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps({
            "answer": "Las tablets Xiaomi destacan por su relación calidad-precio.",
            "blocks": [
                {
                    "type": "suggestions",
                    "title": "Búsquedas sugeridas",
                    "items": [
                        {"query": "tablet xiaomi pad 6", "reason": "Pantalla 144Hz"},
                        {"query": "laptop lenovo 2000 soles", "reason": "Ambigua con precio"},
                        {"query": "tablet barata economica", "reason": "Ambigua"},
                        {"query": "", "reason": "Invalida"},
                    ],
                }
            ],
        }),
    )

    res = asyncio.run(
        ask_search_assistant(
            question="¿Qué opinas de las tablet de xiaomi?",
            products=[],
            query="tablet samsung galaxy tab s9",
            model="gemini-3.5-flash-lite",
        )
    )
    assert "Xiaomi" in res["answer"]
    assert res["blocks"][0]["type"] == "suggestions"
    assert len(res["blocks"][0]["items"]) == 1
    assert res["blocks"][0]["items"][0]["query"] == "tablet xiaomi pad 6"


def test_chat_hides_unsolicited_price_blocks_on_technical_question(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps({
            "answer": "En pantalla y procesador destaca la serie Galaxy Tab S.",
            "blocks": [
                {
                    "type": "chart",
                    "title": "Comparativa de precios",
                    "bars": [{"idx": 0, "label": "Samsung G5"}],
                },
                {
                    "type": "table",
                    "title": "Comparativa técnica",
                    "headers": ["Modelo", "Pantalla"],
                    "rows": [["Samsung G5", "27 QHD"]],
                },
            ],
        }),
    )

    res = asyncio.run(
        ask_search_assistant(
            question="¿Cuál es mejor en procesador y pantalla?",
            products=SAMPLE_PRODUCTS,
            query="monitor",
            model="gemini-3.5-flash-lite",
        )
    )
    assert [b["type"] for b in res["blocks"]] == ["table"]


def test_chat_sanitizes_spec_bars_scores(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps({
            "answer": "La Galaxy Tab S11 destaca en pantalla y la Xiaomi Pad 8 en batería.",
            "blocks": [
                {
                    "type": "spec_bars",
                    "title": "Comparativa técnica",
                    "models": ["Xiaomi Pad 8", "Galaxy Tab S11"],
                    "metrics": [
                        {"label": "Pantalla", "scores": [80, 120], "notes": ["IPS 144Hz", "AMOLED"]},
                        {"label": "Batería", "scores": [92, 85], "notes": ["9200mAh", "8400mAh"]},
                    ],
                }
            ],
        }),
    )

    res = asyncio.run(
        ask_search_assistant(
            question="¿Cuál es mejor Xiaomi Pad 8 o Samsung S11?",
            products=SAMPLE_PRODUCTS,
            query="tablet",
            model="gemini-3.5-flash-lite",
        )
    )
    assert res["blocks"][0]["type"] == "spec_bars"
    assert res["blocks"][0]["metrics"][0]["scores"] == [80, 100]


def test_chat_includes_product_cards_on_attribute_or_product_lookup(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(
        "pricewatch.services.chat._call_gemini_chat",
        lambda _p, _m: json.dumps({
            "answer": "El Samsung Odyssey G5 incluye panel QHD de 27 pulgadas.",
            "blocks": [
                {
                    "type": "cards",
                    "title": "Productos consultados",
                    "items": [{"idx": 0, "badge": "27\" QHD", "reason": "Pantalla QHD 165Hz"}],
                }
            ],
        }),
    )

    res = asyncio.run(
        ask_search_assistant(
            question="¿y el Samsung G5?",
            products=SAMPLE_PRODUCTS,
            query="monitor",
            model="gemini-3.5-flash-lite",
        )
    )
    assert res["blocks"][0]["type"] == "cards"
    assert res["blocks"][0]["items"][0]["name"] == "Monitor Samsung Odyssey G5 27 QHD"

import asyncio
import json
from unittest.mock import patch

import pytest

from pricewatch.core.cache import CacheBackend
from pricewatch.core.models import Item
from pricewatch.services.matcher import parse_query, parse_query_hybrid, rank_items, score_item
from pricewatch.services.specs import extract_specs_fast


def test_parse_specific_laptop_query():
    pq = parse_query("Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11")
    assert pq.core_query == "rog strix g16"
    assert pq.fallback_query == "rog strix"
    labels = {s.label for s in pq.specs}
    assert {"Ultra 9", "RTX 5070", "16GB", "1TB", "8GB", "Windows 11"} <= labels


def test_rank_items_distinguishes_exact_similar_and_filters_accessories():
    pq = parse_query("Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11")
    items = [
        Item("Falabella", "Mochila ASUS ROG Strix 16 pulgadas", "https://t.test/mochila", 299.0, "PEN"),
        Item("Promart", "Auriculares de gaming Asus ROG Strix Go Core Cableado", "https://t.test/auric", 479.0, "PEN"),
        Item("Promart", "ASUS ROG STRIX XG259CMS - Monitor Gamer 24.5", "https://t.test/monitor", 1255.0, "PEN"),
        Item("Promart", "Motherboard ASUS ROG STRIX B860-A GAMING WIFI", "https://t.test/mobo", 1257.0, "PEN"),
        Item("Ripley", "Laptop Asus ROG Strix G16 Core Ultra 9 16GB 1TB RTX 4060", "https://t.test/4060", 6500.0, "PEN"),
        Item(
            "Promart",
            "Laptop Gamer Asus ROG Strix G16 Core Ultra 9 16GB RAM 1TB SSD RTX 5070 8GB Windows 11",
            "https://t.test/exact",
            7999.0,
            "PEN",
        ),
    ]
    ranked = rank_items(items, pq)
    assert len(ranked) == 2
    assert ranked[0].item.url == "https://t.test/exact"
    assert ranked[0].match_tier == "exact"
    assert ranked[1].item.url == "https://t.test/4060"
    assert ranked[1].match_tier == "similar"
    assert "RTX 5070" in ranked[1].missing_specs


def test_extract_specs_fast_organizes_raw_store_text():
    specs = extract_specs_fast(
        'Laptop gamer Asus ROG Strix G16 16" WUXGA 165 Hz, Ryzen 9 8940HX, '
        "512 GB SSD, 16 GB RAM, RTX 5060 8 GB, Windows 11 Home, gris + mochila y mouse"
    )
    assert specs.category == "laptop"
    assert specs.cpu and "Ryzen 9" in specs.cpu
    assert specs.gpu and "RTX 5060" in specs.gpu
    assert specs.ram == "16 GB"
    assert specs.storage == "512 GB"
    assert specs.os and "Windows 11" in specs.os


def test_extract_specs_fast_reads_oechsle_description_prose():
    desc = (
        "Capacidad de almacenamiento: 128GB | Color: Gris | "
        "Tablet Samsung GALAXY TAB S11 SM-X730 11 128GB 12GB Gris: "
        "- 128GB de Memoria Interna. - 12GB de RAM. - Pantalla 11 pulgadas. "
        "- Batería de 8400 mAh. - Cámara Trasera 13 MP. - Cámara Frontal 12 MP. "
        "- Sistema Operativo: Android 16. - Procesador: Mediatek Dimensity 9400+."
    )
    specs = extract_specs_fast("Tablet Samsung Galaxy Tab S11 SM-X730 11 128GB 12GB Gris", desc)
    assert specs.cpu and "Dimensity 9400+" in specs.cpu
    assert specs.ram == "12GB"
    assert specs.storage == "128GB"
    assert specs.os == "Android 16"
    assert specs.attributes
    assert specs.attributes.get("Batería") == "8400 mAh"
    assert specs.attributes.get("Cámara trasera") == "13 MP"
    assert specs.attributes.get("Cámara frontal") == "12 MP"


def test_parse_accessory_query_keeps_accessories():
    pq = parse_query("Mochila ROG 16")
    assert pq.allow_accessories is True
    items = [Item("Coolbox", "Mochila Asus ROG 16 pulgadas", "https://t.test/m1", 250.0, "PEN")]
    ranked = rank_items(items, pq)
    assert len(ranked) == 1
    assert ranked[0].match_tier == "exact"


def test_memory_cache_and_rate_limit():
    async def _run():
        c = CacheBackend(redis_url=None)
        assert c.backend_name == "memory"
        await c.set_json("k1", {"ok": True}, ttl_sec=10)
        assert await c.get_json("k1") == {"ok": True}
        assert await c.allow_rate("ip:1", limit=2, window_sec=60) is True
        assert await c.allow_rate("ip:1", limit=2, window_sec=60) is True
        assert await c.allow_rate("ip:1", limit=2, window_sec=60) is False
        await c.close()

    asyncio.run(_run())


def test_parse_query_keeps_model_number_for_smartwatch() -> None:
    parsed = parse_query("SMARTWATCH XIAOMI REDMI WATCH 5")
    assert "5" in parsed.core_tokens
    watch5 = Item(store="Promart", name="Smartwatch Xiaomi Redmi Watch 5 Active Negro", url="https://ex.com/5", price=189.0)
    watch6 = Item(store="Coolbox", name="Smartwatch Xiaomi Redmi Watch 6 Active Negro", url="https://ex.com/6", price=209.0)
    watch6_atm = Item(store="Coolbox", name="Smartwatch Xiaomi Redmi Watch 6 2.07 GPS 5 ATM", url="https://ex.com/6a", price=399.0)
    m5 = score_item(watch5, parsed)
    m6 = score_item(watch6, parsed)
    m6_atm = score_item(watch6_atm, parsed)
    assert m5 is not None and m5.score == 100.0 and m5.match_tier == "exact"
    assert m6 is not None and m6.score < 100.0 and m6.match_tier != "exact"
    assert m6_atm is not None and m6_atm.score < 80.0 and m6_atm.match_tier != "exact"


def test_parse_query_dynamic_specs_across_categories() -> None:
    tv = parse_query("Televisor Samsung 65 pulgadas 4K Smart TV")
    tv_labels = {s.label for s in tv.specs}
    assert {"65 pulgadas", "4K", "SMART TV"} <= tv_labels

    washer = parse_query("Lavadora Samsung 13 kg Inverter")
    washer_labels = {s.label for s in washer.specs}
    assert {"13KG", "INVERTER"} <= washer_labels


@pytest.mark.asyncio
async def test_parse_query_hybrid_refines_natural_language_with_cache(monkeypatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    cache = CacheBackend()
    fake_json = json.dumps({
        "core_query": "refrigeradora lg",
        "specs": ["No Frost", "400 litros"],
        "department": "electrohogar",
    })

    with patch("pricewatch.services.matcher._call_gemini_query_parse", return_value=fake_json) as mock_call:
        pq1 = await parse_query_hybrid(
            "quiero una refrigeradora barata lg no frost de 400 litros",
            model="gemini-3.5-flash-lite",
            cache=cache,
        )
        pq2 = await parse_query_hybrid(
            "quiero una refrigeradora barata lg no frost de 400 litros",
            model="gemini-3.5-flash-lite",
            cache=cache,
        )

    assert mock_call.call_count == 1
    assert pq1.core_query == "refrigeradora lg"
    assert pq1.target_category == "electrohogar"
    assert any("no frost" in s.label.lower() for s in pq1.specs)
    assert pq2.core_query == pq1.core_query
    await cache.close()


def test_rank_laptop_demotes_accessories_toys_and_price_outliers() -> None:
    pq = parse_query("laptop", category="tecnologia")
    items = [
        Item(
            "Wong",
            "Soporte Plegable Kuzler de Laptop",
            "https://t.test/soporte",
            29.0,
            "PEN",
            raw_specs="Kuzler · Accesorios de Computadores",
        ),
        Item(
            "Wong",
            'Fiddler Cooler para Laptop 15"',
            "https://t.test/cooler",
            49.9,
            "PEN",
        ),
        Item(
            "Wong",
            "Primer Laptop Aprendizaje Fisher-Price",
            "https://t.test/juguete",
            80.9,
            "PEN",
            raw_specs="Fisher Price · Juguetes de Aprendizaje",
        ),
        Item(
            "PlazaVea",
            "Laptop Lenovo ThinkPad T14 Ryzen 7 Pro 16GB RAM 512GB SSD",
            "https://t.test/lenovo",
            1848.8,
            "PEN",
        ),
        Item(
            "Promart",
            "Reacondicionado Laptop HP ProBook 440 G9 Core i7 12va 16GB RAM 512GB SSD",
            "https://t.test/hp",
            2064.0,
            "PEN",
        ),
        Item(
            "Oechsle",
            "Accesorio Generico para Laptop Modelo X",
            "https://t.test/prep",
            60.0,
            "PEN",
        ),
    ]
    ranked = rank_items(items, pq)
    exact_urls = {m.item.url for m in ranked if m.match_tier == "exact"}
    assert exact_urls == {"https://t.test/lenovo", "https://t.test/hp"}
    assert ranked[0].item.url in exact_urls
    for m in ranked:
        if m.item.url in {"https://t.test/juguete", "https://t.test/prep"}:
            assert m.match_tier == "related"


def test_explicit_accessory_query_allows_accessories() -> None:
    pq = parse_query("soporte laptop")
    assert pq.allow_accessories is True
    items = [Item("Wong", "Soporte Plegable Kuzler de Laptop", "https://t.test/sop", 29.0, "PEN")]
    ranked = rank_items(items, pq)
    assert len(ranked) == 1
    assert ranked[0].match_tier == "exact"


def test_tablet_galaxy_tab_not_misclassified_as_celular() -> None:
    pq = parse_query("TABLET SAMSUNG GALAXY TAB S9")
    assert pq.target_category == "tablet"
    tab = Item(
        "Oechsle",
        "TABLET SAMSUNG GALAXY TAB S9 11 256GB WIFI S PEN - BEIGE",
        "https://www.oechsle.pe/tablet-samsung-galaxy-tab-s9-11-256gb-wifi-s-pen-beige-1001796257/p",
        4479.0,
        "PEN",
    )
    ranked = rank_items([tab], pq)
    assert len(ranked) == 1
    assert ranked[0].match_tier == "exact"

import asyncio

from pricewatch.core.cache import CacheBackend
from pricewatch.core.models import Item
from pricewatch.services.matcher import parse_query, rank_items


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

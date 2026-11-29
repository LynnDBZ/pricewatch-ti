"""Pruebas para el servicio de autocompletado local + Google Suggest."""
from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from pricewatch.core.models import Item
from pricewatch.core.storage import Database
from pricewatch.services.suggest import build_suggestions, infer_category, rank_local_candidates


def test_infer_category_detects_common_hardware() -> None:
    assert infer_category('Asus ROG Strix OLED XG32UQDS 32"')[0] == "tecnologia"
    assert infer_category("Xiaomi Poco X8 Pro Max 256GB")[0] == "celulares"
    assert infer_category("Laptop Lenovo IdeaPad Slim 3")[0] == "tecnologia"
    assert infer_category("Lavadora Samsung 13 Kg")[0] == "electrohogar"


def test_rank_local_candidates_handles_typos_and_prefixes() -> None:
    candidates = [
        "Asus ROG Strix OLED XG32UQDS 32",
        "Sony WH-1000XM5 Negro",
        "Xiaomi Poco X8 Pro 256GB",
    ]
    matches = rank_local_candidates("og strix", candidates)
    assert matches[0] == "Asus ROG Strix OLED XG32UQDS 32"


@pytest.mark.asyncio
async def test_build_suggestions_merges_local_and_google(tmp_path) -> None:
    db = Database(str(tmp_path / "test.db"))
    db.save(
        [Item(store="PlazaVea", name="Xiaomi Poco X8 Pro 256GB", url="https://ex.com/1", price=1999.0)],
        "2026-11-29",
    )

    with patch(
        "pricewatch.services.suggest.fetch_google_suggestions",
        new=AsyncMock(return_value=["xiaomi poco x8 pro max", "Xiaomi Poco X8 Pro 256GB"]),
    ):
        items = await build_suggestions("poco x8", db=db, category="all", limit=8)

    texts = [it["text"] for it in items]
    assert "Xiaomi Poco X8 Pro 256GB" in texts
    assert "xiaomi poco x8 pro max" in texts
    assert len(texts) == len({t.lower() for t in texts})
    assert items[0]["source"] == "local"
    assert items[0]["category"] == "Celulares y Audio"
    db.close()

"""Extractor para tiendas basadas en API de catálogo VTEX (Promart, Coolbox)."""
from __future__ import annotations

import re
from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item


def vtex_categories(p: dict) -> list[str]:
    cats = p.get("categories") or []
    if isinstance(cats, dict):
        cats = cats.get("json", [])
    return [c.strip("/").split("/")[-1] for c in cats if isinstance(c, str) and c.strip("/")]


def parse_vtex(products: list[dict], base_url: str, cfg: StoreCfg,
               apply_category_filter: bool = True) -> list[Item]:
    items = []
    for p in products:
        price = None
        for it in p.get("items", []):
            for s in it.get("sellers", []):
                o = s.get("commertialOffer") or {}
                if o.get("Price", 0) > 0 and o.get("AvailableQuantity", 1) > 0:
                    price = float(o["Price"])
                    break
            if price:
                break
        if not price or not p.get("link"):
            continue
        cats = vtex_categories(p)
        if apply_category_filter and cfg.category_regex and cats and not any(
                re.search(cfg.category_regex, c, re.IGNORECASE) for c in cats):
            continue
        imgs = (p.get("items") or [{}])[0].get("images") or [{}]
        items.append(Item(cfg.name, " ".join(p["productName"].split()),
                          urljoin(base_url, p["link"]), price, cfg.currency,
                          imgs[0].get("imageUrl")))
    return items

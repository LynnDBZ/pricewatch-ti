"""Extractor para Falabella y Sodimac (__NEXT_DATA__)."""
from __future__ import annotations

from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item
from .common import extract_next_data, parse_price


def _falabella_price(prices: list[dict]) -> float:
    """Precio vigente SIN tarjeta: evento/internet; si no hay, el normal."""
    current = {}
    for pr in prices:
        if not pr.get("crossed") and pr.get("price"):
            current.setdefault(pr["type"], pr["price"][0])
    for t in ("eventPrice", "internetPrice", "normalPrice"):
        if t in current:
            return parse_price(str(current[t]))
    for pr in prices:
        if pr.get("type") == "normalPrice" and pr.get("price"):
            return parse_price(str(pr["price"][0]))
    raise ValueError("sin precio")


def parse_next_falabella(html: str, base_url: str, cfg: StoreCfg) -> list[Item]:
    results = extract_next_data(html)["props"]["pageProps"].get("results", [])
    items = []
    for r in results:
        try:
            price = _falabella_price(r.get("prices", []))
        except (ValueError, KeyError):
            continue
        img = (r.get("mediaUrls") or [None])[0]
        items.append(Item(cfg.name, " ".join(r["displayName"].split()),
                          urljoin(base_url, r["url"]), price, cfg.currency, img))
    return items

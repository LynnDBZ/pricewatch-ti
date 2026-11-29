"""Extractor para Falabella y Sodimac (__NEXT_DATA__)."""
from __future__ import annotations

from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item
from .common import extract_next_data, parse_price


def _falabella_prices(prices: list[dict]) -> tuple[float, float | None, float | None]:
    """Devuelve (precio_vigente, precio_antes, precio_cmr)."""
    current = {}
    crossed_normal: float | None = None
    cmr_price: float | None = None

    for pr in prices:
        vals = pr.get("price") or []
        if not vals:
            continue
        ptype = pr.get("type")
        if pr.get("crossed") and ptype == "normalPrice":
            try:
                crossed_normal = parse_price(str(vals[0]))
            except ValueError:
                pass
        elif not pr.get("crossed"):
            current.setdefault(ptype, vals[0])

    public_price: float | None = None
    for t in ("eventPrice", "internetPrice", "normalPrice"):
        if t in current:
            public_price = parse_price(str(current[t]))
            break
    if public_price is None:
        for pr in prices:
            if pr.get("type") == "normalPrice" and pr.get("price"):
                public_price = parse_price(str(pr["price"][0]))
                break
    if public_price is None:
        raise ValueError("sin precio")

    if "cmrPrice" in current:
        try:
            cval = parse_price(str(current["cmrPrice"]))
            if 0 < cval < public_price:
                cmr_price = cval
        except ValueError:
            pass

    list_price = crossed_normal if (crossed_normal and crossed_normal > public_price) else None
    return public_price, list_price, cmr_price


def parse_next_falabella(html: str, base_url: str, cfg: StoreCfg) -> list[Item]:
    results = extract_next_data(html)["props"]["pageProps"].get("results", [])
    items = []
    for r in results:
        try:
            price, list_price, card_price = _falabella_prices(r.get("prices", []))
        except (ValueError, KeyError):
            continue
        img = (r.get("mediaUrls") or [None])[0]
        items.append(Item(
            cfg.name,
            " ".join(r["displayName"].split()),
            urljoin(base_url, r["url"]),
            price,
            cfg.currency,
            img,
            list_price=list_price,
            card_price=card_price,
            card_name="CMR" if card_price else None,
        ))
    return items

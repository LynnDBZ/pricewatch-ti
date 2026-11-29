"""Extractor para tiendas basadas en API de catálogo VTEX (Promart, Coolbox)."""
from __future__ import annotations

import re
from html import unescape
from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item

_TAG_RE = re.compile(r"<[^>]+>")


def vtex_categories(p: dict) -> list[str]:
    cats = p.get("categories") or []
    if isinstance(cats, dict):
        cats = cats.get("json", [])
    return [c.strip("/").split("/")[-1] for c in cats if isinstance(c, str) and c.strip("/")]


def _extract_vtex_raw_specs(p: dict) -> str | None:
    """Extrae atributos de ficha técnica y descripción de la misma respuesta VTEX."""
    parts: list[str] = []
    skip = {"Vendido por", "Garantía", "Atributos", "Alto", "Ancho", "Largo", "Ficha Técnica"}
    for key in p.get("allSpecifications") or []:
        if key in skip:
            continue
        val = p.get(key)
        if isinstance(val, list) and val:
            parts.append(f"{key}: {', '.join(str(v) for v in val)}")
        elif isinstance(val, str) and val.strip():
            parts.append(f"{key}: {val.strip()}")
    desc = p.get("description") or p.get("metaTagDescription") or ""
    if desc:
        clean_desc = " ".join(_TAG_RE.sub(" ", unescape(desc)).split())
        if clean_desc:
            parts.append(clean_desc[:600])
    return " | ".join(parts) if parts else None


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
        items.append(Item(
            cfg.name,
            " ".join(p["productName"].split()),
            urljoin(base_url, p["link"]),
            price,
            cfg.currency,
            imgs[0].get("imageUrl"),
            _extract_vtex_raw_specs(p),
        ))
    return items

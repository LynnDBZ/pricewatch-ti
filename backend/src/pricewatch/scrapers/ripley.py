"""Extractor para Ripley (__NEXT_DATA__)."""
from __future__ import annotations

import re
import unicodedata
from urllib.parse import urljoin

from ..core.config import StoreCfg
from ..core.models import Item
from .common import extract_next_data


def ripley_slug(name: str) -> str:
    """Nombre -> parte del enlace de Ripley (ej. 'LAPTOP ... 15.6”' -> 'laptop-...-156')."""
    for sym in "™®©":
        name = name.replace(sym, "")
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    s = s.replace(".", "")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def parse_next_ripley(html: str, base_url: str, cfg: StoreCfg) -> list[Item]:
    page_props = extract_next_data(html)["props"]["pageProps"]
    products = (
        page_props.get("findabilityProps", {}).get("data", {}).get("products")
        or page_props.get("products")
        or []
    )
    links = {}
    for path, pid in re.findall(r'href="(/[^"?#]*-([a-z]{0,3}\d+p?))[?"#]', html):
        links.setdefault(pid, urljoin(base_url, path))
    items = []
    for p in products:
        try:
            price = float(p["priceNumber"])
        except (KeyError, TypeError, ValueError):
            continue
        pid = str(p.get("parentProductID") or p["sku"]).lower()
        url = links.get(pid) or urljoin(base_url, f"/{ripley_slug(p['name'])}-{pid}")
        items.append(Item(cfg.name, " ".join(p["name"].split()), url, price,
                          p.get("currency") or cfg.currency, p.get("primaryImage")))
    return items

"""Extractor genérico por selectores CSS."""
from __future__ import annotations

import logging
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from ..core.config import StoreCfg
from ..core.models import Item
from .common import parse_price

log = logging.getLogger(__name__)


def parse_html(html: str, base_url: str, cfg: StoreCfg) -> tuple[list[Item], str | None]:
    """Extrae productos de una página y devuelve también la URL de la página siguiente."""
    soup = BeautifulSoup(html, "lxml")
    sel = cfg.selectors
    items: list[Item] = []
    for card in soup.select(sel["item"]):
        name_el = card.select_one(sel["name"])
        price_el = card.select_one(sel["price"])
        link_el = card.select_one(sel.get("link", sel["name"]))
        if not (name_el and price_el and link_el and link_el.get("href")):
            continue
        attr = sel.get("name_attr")
        name = (name_el.get(attr) if attr else None) or name_el.get_text(" ", strip=True)
        try:
            price = parse_price(price_el.get_text(" ", strip=True))
        except ValueError:
            log.warning("Precio ilegible en %s", cfg.name)
            continue
        img = card.select_one(sel["image"]) if sel.get("image") else None
        image = urljoin(base_url, img["src"]) if img is not None and img.get("src") else None
        items.append(
            Item(cfg.name, " ".join(name.split()), urljoin(base_url, link_el["href"]),
                 price, cfg.currency, image)
        )
    nxt = None
    if sel.get("next"):
        n = soup.select_one(sel["next"])
        if n is not None and n.get("href"):
            nxt = urljoin(base_url, n["href"])
    return items, nxt

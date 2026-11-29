"""Utilidades compartidas entre extractores de tiendas."""
from __future__ import annotations

import json
import re
from urllib.parse import parse_qsl, quote, quote_plus, urlencode, urlparse, urlunparse
from urllib.robotparser import RobotFileParser

from ..core.config import StoreCfg

USER_AGENT = "PriceWatchTI/1.0 (proyecto academico UTP)"
ROBOTS_TTL_SEC = 86400


def parse_price(text: str) -> float:
    """Convierte '$1,299.00', 'S/ 2.499,00' o '1 299,50' en float."""
    m = re.search(r"\d[\d.,]*", text.replace("\xa0", " ").replace(" ", ""))
    if not m:
        raise ValueError(f"Sin precio en: {text!r}")
    s = m.group().rstrip(".,")
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        head, _, tail = s.rpartition(",")
        s = f"{head.replace(',', '')}.{tail}" if len(tail) in (1, 2) else s.replace(",", "")
    elif "." in s:
        head, _, tail = s.rpartition(".")
        if s.count(".") > 1 or len(tail) == 3:
            s = s.replace(".", "")
    return float(s)


def with_page(url: str, n: int) -> str:
    """Pone/cambia el parámetro ?page=N de una URL."""
    p = urlparse(url)
    q = dict(parse_qsl(p.query, keep_blank_values=True))
    q["page"] = str(n)
    return urlunparse(p._replace(query=urlencode(q)))


def extract_next_data(html: str) -> dict:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.DOTALL)
    if not m:
        raise ValueError("La página no trae __NEXT_DATA__ (¿cambió la tienda o bloqueó el acceso?)")
    return json.loads(m.group(1))


def build_search_url(cfg: StoreCfg, query: str) -> str | None:
    """Construye la URL de búsqueda en vivo para cualquier tecnología o modelo."""
    q = query.strip()
    if not q:
        return None
    if cfg.type == "vtex_api":
        p = urlparse(cfg.start_url)
        origin = f"{p.scheme}://{p.netloc}"
        # VTEX rechaza '+' (quote_plus) en algunos WAF con 400; '%20' (quote) funciona limpio
        return f"{origin}/api/catalog_system/pub/products/search?ft={quote(q)}&_from=0&_to=24"
    if not cfg.search_url:
        return None
    if "?" in cfg.search_url and cfg.search_url.index("?") < cfg.search_url.index("{query}"):
        return cfg.search_url.replace("{query}", quote_plus(q))
    return cfg.search_url.replace("{query}", quote(q, safe=""))


def can_fetch(robots_txt: str | None, url: str) -> bool:
    if not robots_txt:
        return True
    rp = RobotFileParser()
    rp.parse(robots_txt.splitlines())
    return rp.can_fetch(USER_AGENT, url)

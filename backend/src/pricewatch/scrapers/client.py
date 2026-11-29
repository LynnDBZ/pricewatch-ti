"""Clientes HTTP (asíncrono paralelo y síncrono) que orquestan los extractores."""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import httpx
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from ..core.cache import CacheBackend
from ..core.config import StoreCfg
from ..core.models import Item
from ..services.matcher import ParsedQuery
from .common import ROBOTS_TTL_SEC, USER_AGENT, build_search_url, can_fetch, with_page
from .falabella import parse_next_falabella
from .html import parse_html
from .ripley import parse_next_ripley
from .serper import fetch_serper_shopping
from .vtex import parse_vtex, vtex_categories

log = logging.getLogger(__name__)


def parse_page(html: str, url: str, cfg: StoreCfg,
               min_price: float | None = None) -> tuple[list[Item], str | None]:
    """Punto único de entrada según el tipo de tienda (páginas HTML)."""
    if cfg.type == "next_falabella":
        items, nxt = parse_next_falabella(html, url, cfg), None
    elif cfg.type == "next_ripley":
        items, nxt = parse_next_ripley(html, url, cfg), None
    else:
        items, nxt = parse_html(html, url, cfg)
    threshold = cfg.min_price if min_price is None else min_price
    return [i for i in items if i.price >= threshold], nxt


@dataclass
class StoreSearchResult:
    store: str
    items: list[Item]
    elapsed_ms: int
    query_used: str
    error: str | None = None


class AsyncScraper:
    """Scraper asíncrono paralelo con caché persistente de robots.txt."""

    def __init__(self, delay: float = 2.0, cache: CacheBackend | None = None):
        self.delay = delay
        self.cache = cache or CacheBackend()
        self._headers = {
            "User-Agent": USER_AGENT,
            "Accept-Language": "es-PE,es;q=0.9",
        }
        self._client = httpx.AsyncClient(
            headers=self._headers,
            follow_redirects=True,
            timeout=httpx.Timeout(10.0),
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args) -> None:
        await self.close()

    async def allowed(self, url: str, timeout: float = 3.0) -> bool:
        p = urlparse(url)
        origin = f"{p.scheme}://{p.netloc}"
        cache_key = f"robots:{origin}"
        cached = await self.cache.get_json(cache_key)
        if cached is not None:
            if cached.get("blocked"):
                return False
            return can_fetch(cached.get("text"), url)

        try:
            r = await self._client.get(origin + "/robots.txt", timeout=timeout)
            text = r.text if r.status_code == 200 else ""
            await self.cache.set_json(cache_key, {"text": text, "blocked": False}, ROBOTS_TTL_SEC)
            return can_fetch(text, url)
        except httpx.HTTPError:
            log.warning("No se pudo leer robots.txt de %s", origin)
            return False

    async def _fetch_search_once(
        self,
        cfg: StoreCfg,
        query: str,
        timeout: float,
        offset: int = 0,
    ) -> list[Item]:
        url = build_search_url(cfg, query, offset=offset)
        if not url:
            return []
        if not await self.allowed(url, timeout=min(timeout, 2.5)):
            log.warning("robots.txt no permite %s; se omite", url)
            return []
        resp = await self._client.get(url, timeout=timeout)
        resp.raise_for_status()
        if cfg.type == "vtex_api":
            p = urlparse(cfg.start_url)
            origin = f"{p.scheme}://{p.netloc}"
            return parse_vtex(resp.json(), origin, cfg, apply_category_filter=False)
        items, _ = parse_page(resp.text, str(resp.url), cfg, min_price=0.0)
        return items

    async def search_store(
        self,
        cfg: StoreCfg,
        parsed: ParsedQuery,
        timeout: float = 4.0,
        offset: int = 0,
    ) -> StoreSearchResult:
        """Ejecuta una búsqueda rápida paginada con fallback si la consulta núcleo da 0 en offset=0."""
        t0 = time.perf_counter()
        used = parsed.core_query
        try:
            items = await self._fetch_search_once(cfg, parsed.core_query, timeout, offset=offset)
            if not items and offset == 0 and parsed.fallback_query:
                used = parsed.fallback_query
                items = await self._fetch_search_once(cfg, parsed.fallback_query, timeout, offset=0)
            unique = {i.url: i for i in items}
            elapsed = int((time.perf_counter() - t0) * 1000)
            return StoreSearchResult(cfg.name, list(unique.values()), elapsed, used)
        except Exception as exc:  # noqa: BLE001
            elapsed = int((time.perf_counter() - t0) * 1000)
            log.warning("Error buscando '%s' en %s: %s", used, cfg.name, exc)
            return StoreSearchResult(cfg.name, [], elapsed, used, error=str(exc))

    async def search_serper(self, parsed: ParsedQuery, api_key: str,
                            timeout: float = 6.0) -> StoreSearchResult:
        """Consulta Google Shopping Perú vía Serper.dev (Falabella, Ripley, Hiraoka, etc.)."""
        items, elapsed, err = await fetch_serper_shopping(
            self._client, parsed.core_query, api_key, timeout=timeout
        )
        return StoreSearchResult("Google Shopping (PE)", items, elapsed, parsed.core_query, error=err)

    async def search_all_stream(
        self,
        stores: list[StoreCfg],
        parsed: ParsedQuery,
        timeout: float = 6.0,
        serper_api_key: str | None = None,
        offset: int = 0,
    ) -> AsyncIterator[StoreSearchResult]:
        """Consulta las tiendas compatibles en paralelo y emite resultados conforme responde cada una."""
        live_stores = [cfg for cfg in stores if build_search_url(cfg, parsed.core_query, offset=offset)]
        tasks = [
            asyncio.create_task(self.search_store(cfg, parsed, timeout, offset=offset))
            for cfg in live_stores
        ]
        if serper_api_key and offset == 0:
            tasks.append(asyncio.create_task(self.search_serper(parsed, serper_api_key, timeout)))
        for fut in asyncio.as_completed(tasks):
            yield await fut

    async def scrape_store(self, cfg: StoreCfg) -> list[Item]:
        """Scrapeo completo paginado para actualización diaria de catálogo."""
        found: list[Item] = []
        if cfg.type == "vtex_api":
            p = urlparse(cfg.start_url)
            origin = f"{p.scheme}://{p.netloc}"
            for page in range(cfg.max_pages):
                a, b = page * 50, page * 50 + 49
                url = (f"{origin}/api/catalog_system/pub/products/search"
                       f"?ft={cfg.api_query}&_from={a}&_to={b}")
                if not await self.allowed(url):
                    break
                resp = await self._client.get(url, timeout=20.0)
                resp.raise_for_status()
                data = resp.json()
                items = parse_vtex(data, origin, cfg, apply_category_filter=True)
                found += items
                if len(data) < 50:
                    break
                await asyncio.sleep(self.delay)
        else:
            url: str | None = cfg.start_url
            for page in range(cfg.max_pages):
                if not url or not await self.allowed(url):
                    break
                resp = await self._client.get(url, timeout=20.0)
                resp.raise_for_status()
                items, url = parse_page(resp.text, str(resp.url), cfg)
                found += items
                if not items:
                    break
                if cfg.type.startswith("next_"):
                    url = with_page(cfg.start_url, page + 2)
                if url:
                    await asyncio.sleep(self.delay)
        unique = {i.url: i for i in found if i.price >= cfg.min_price}
        return list(unique.values())


class Scraper:
    """Scraper síncrono (mantiene compatibilidad con CLI tradicional y tests)."""

    def __init__(self, delay: float = 2.0):
        self.delay = delay
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        retry = Retry(total=3, backoff_factor=1, status_forcelist=[429, 500, 502, 503, 504])
        self.session.mount("https://", HTTPAdapter(max_retries=retry))
        self.session.mount("http://", HTTPAdapter(max_retries=retry))
        self._robots: dict[str, RobotFileParser | None] = {}

    def allowed(self, url: str) -> bool:
        p = urlparse(url)
        origin = f"{p.scheme}://{p.netloc}"
        if origin not in self._robots:
            rp = RobotFileParser()
            try:
                r = self.session.get(origin + "/robots.txt", timeout=15)
                if r.status_code == 200:
                    rp.parse(r.text.splitlines())
                    self._robots[origin] = rp
                else:
                    self._robots[origin] = None
            except requests.RequestException:
                log.warning("No se pudo leer robots.txt de %s", origin)
                return False
        rp = self._robots[origin]
        return True if rp is None else rp.can_fetch(USER_AGENT, url)

    def _scrape_vtex(self, cfg: StoreCfg) -> list[Item]:
        p = urlparse(cfg.start_url)
        origin = f"{p.scheme}://{p.netloc}"
        found: list[Item] = []
        for page in range(cfg.max_pages):
            a, b = page * 50, page * 50 + 49
            url = (f"{origin}/api/catalog_system/pub/products/search"
                   f"?ft={cfg.api_query}&_from={a}&_to={b}")
            if not self.allowed(url):
                log.warning("robots.txt no permite la API de %s; se omite", cfg.name)
                break
            resp = self.session.get(url, timeout=20)
            resp.raise_for_status()
            data = resp.json()
            items = parse_vtex(data, origin, cfg)
            found += items
            if data and not items and cfg.category_regex:
                seen = sorted({c for pr in data for c in vtex_categories(pr)})[:8]
                log.warning("%s: ningún producto pasó el filtro de categoría. Categorías vistas: %s",
                            cfg.name, seen)
            if len(data) < 50:
                break
            time.sleep(self.delay)
        return found

    def scrape_store(self, cfg: StoreCfg) -> list[Item]:
        if cfg.type == "vtex_api":
            found = self._scrape_vtex(cfg)
        else:
            found = []
            url: str | None = cfg.start_url
            for page in range(cfg.max_pages):
                if not url:
                    break
                if not self.allowed(url):
                    log.warning("robots.txt no permite %s; se omite", url)
                    break
                resp = self.session.get(url, timeout=20)
                resp.raise_for_status()
                items, url = parse_page(resp.text, resp.url, cfg)
                found += items
                if not items:
                    break
                if cfg.type.startswith("next_"):
                    url = with_page(cfg.start_url, page + 2)
                if url:
                    time.sleep(self.delay)
        unique = {i.url: i for i in found if i.price >= cfg.min_price}
        return list(unique.values())

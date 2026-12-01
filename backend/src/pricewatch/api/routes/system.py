"""Rutas de estado del sistema, tiendas configuradas y refresco manual."""
from __future__ import annotations

import asyncio
import logging
import secrets

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, Request

from ...core.cache import CacheBackend
from ...core.config import Settings, StoreCfg
from ...core.models import Item
from ...core.storage import Database
from ...scrapers import AsyncScraper

log = logging.getLogger(__name__)
router = APIRouter()
_scrape_lock = asyncio.Lock()


@router.get("/health")
async def health(request: Request) -> dict:
    d: Database = request.app.state.db
    c: CacheBackend = request.app.state.cache
    st: Settings = request.app.state.settings
    return {
        "status": "ok",
        "db_backend": d.backend,
        "cache_backend": c.backend_name,
        "stores_enabled": len(request.app.state.stores),
        "ai_enabled": bool(getattr(request.app.state, "ai_enabled", False)),
        "ai_status": getattr(request.app.state, "ai_status", "desconocido"),
        "ai_model": st.model,
    }


@router.get("/api/stores")
async def list_stores(request: Request) -> dict:
    configured: list[StoreCfg] = request.app.state.stores
    return {
        "stores": [
            {
                "name": s.name,
                "type": s.type,
                "currency": s.currency,
                "supports_live_search": bool(s.type == "vtex_api" or s.search_url),
            }
            for s in configured
        ]
    }


async def _run_catalog_refresh(app) -> None:
    if _scrape_lock.locked():
        log.info("Refresco de catálogo ya en ejecución; se omite corrida duplicada.")
        return
    async with _scrape_lock:
        from ...cli import today

        sc: AsyncScraper = app.state.scraper
        configured: list[StoreCfg] = app.state.stores
        d: Database = app.state.db
        results = await asyncio.gather(
            *(sc.scrape_store(cfg) for cfg in configured),
            return_exceptions=True,
        )
        items: list[Item] = []
        for cfg, res in zip(configured, results):
            if isinstance(res, Exception):
                log.error("Error refrescando %s: %s", cfg.name, res)
            else:
                items.extend(res)
        if items:
            d.save(items, today())
            log.info("Catálogo actualizado en segundo plano: %d productos", len(items))


@router.post("/api/scrape/run")
async def trigger_scrape(
    request: Request,
    background_tasks: BackgroundTasks,
    x_admin_token: str | None = Header(default=None),
) -> dict:
    st: Settings = request.app.state.settings
    if not st.admin_token or not x_admin_token or not secrets.compare_digest(x_admin_token, st.admin_token):
        raise HTTPException(status_code=401, detail="Token inválido o no configurado")
    if _scrape_lock.locked():
        return {"status": "already_running"}
    background_tasks.add_task(_run_catalog_refresh, request.app)
    return {"status": "scheduled"}

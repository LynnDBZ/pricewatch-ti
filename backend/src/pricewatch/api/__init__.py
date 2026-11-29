"""Fábrica de la aplicación FastAPI."""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ..core.cache import CacheBackend
from ..core.config import Settings, StoreCfg, get_settings, load_stores
from ..core.storage import Database
from ..scrapers import AsyncScraper
from ..services.specs import verify_gemini_startup
from .routes import catalog, search, system

log = logging.getLogger(__name__)


def create_app(
    settings: Settings | None = None,
    db: Database | None = None,
    cache: CacheBackend | None = None,
    stores: list[StoreCfg] | None = None,
    scraper: AsyncScraper | None = None,
) -> FastAPI:
    st = settings or get_settings()
    owns_resources = db is None

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.settings = st
        app.state.db = db or Database(st.database_url or st.db_path)
        app.state.cache = cache or CacheBackend(st.redis_url)
        app.state.stores = stores if stores is not None else load_stores()
        app.state.scraper = scraper or AsyncScraper(st.request_delay, cache=app.state.cache)
        if owns_resources:
            ai_ok, ai_msg = await verify_gemini_startup(st.model)
            app.state.ai_enabled = ai_ok
            app.state.ai_status = ai_msg
            if not ai_ok:
                await app.state.scraper.close()
                await app.state.cache.close()
                app.state.db.close()
                msg = f"Gemini requerido para iniciar PriceWatch: {ai_msg}"
                log.error(msg)
                raise RuntimeError(msg)
            log.info("[AI] Gemini: %s", ai_msg)
            print(f"[AI] Gemini: {ai_msg}")
        else:
            app.state.ai_enabled = False
            app.state.ai_status = "test"
        try:
            yield
        finally:
            if owns_resources:
                await app.state.scraper.close()
                await app.state.cache.close()
                app.state.db.close()

    app = FastAPI(title="PriceWatch TI API", version="2.0.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(st.cors_origins),
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(system.router)
    app.include_router(catalog.router)
    app.include_router(search.router)
    return app


app = create_app()

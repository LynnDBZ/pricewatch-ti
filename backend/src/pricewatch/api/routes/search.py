"""Rutas de búsqueda inteligente en vivo (JSON y streaming SSE) con caché diario e historial."""
from __future__ import annotations

import os
from collections.abc import AsyncIterator
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ...core.cache import CacheBackend
from ...core.config import Settings, StoreCfg
from ...core.models import Item
from ...core.storage import Database
from ...scrapers import AsyncScraper
from ...services import (
    ParsedQuery,
    ask_search_assistant,
    build_suggestions,
    organize_specs_ai,
    parse_query_hybrid,
    rank_items,
)
from ...services.specs import RETAIL_DEPARTMENTS, detect_department
from ..serializers import serialize_match, serialize_parsed, sse_event

router = APIRouter(prefix="/api")


def _today_lima() -> str:
    return datetime.now(ZoneInfo("America/Lima")).date().isoformat()


async def _check_rate_limit(request: Request) -> None:
    c: CacheBackend = request.app.state.cache
    ip = request.client.host if request.client else "unknown"
    ok = await c.allow_rate(f"rl:search:{ip}", limit=30, window_sec=60)
    if not ok:
        raise HTTPException(status_code=429, detail="Demasiadas búsquedas seguidas. Espera un minuto.")


async def _get_cached_today(
    cache: CacheBackend,
    db: Database,
    query_norm: str,
    day: str,
) -> dict | None:
    mem_key = f"search:{day}:{query_norm}"
    cached = await cache.get_json(mem_key)
    if cached is not None:
        return cached
    db_cached = db.get_daily_search(query_norm, day)
    if db_cached is not None:
        await cache.set_json(mem_key, db_cached, 3600)
        return db_cached
    return None


async def _persist_search_results(
    cache: CacheBackend,
    db: Database,
    query_norm: str,
    day: str,
    payload: dict,
    serialized_items: list[dict],
    ttl_sec: int,
) -> None:
    if not serialized_items:
        return
    history_items = [
        Item(
            store=it["store"],
            name=it["name"],
            url=it["url"],
            price=it["price"],
            currency=it["currency"],
            image=it.get("image"),
        )
        for it in serialized_items
    ]
    db.save(history_items, day)
    db.save_daily_search(query_norm, day, payload)
    await cache.set_json(f"search:{day}:{query_norm}", payload, ttl_sec)


async def _apply_ai_specs(
    serialized_items: list[dict],
    parsed: ParsedQuery,
    st: Settings,
    cache: CacheBackend,
) -> tuple[list[dict], bool]:
    """Si hay GEMINI_API_KEY, organiza las specs con Gemini y filtra categorías ajenas."""
    if not serialized_items or not os.getenv("GEMINI_API_KEY"):
        return serialized_items, False

    ai_map = await organize_specs_ai(serialized_items, st.model, cache)
    if not ai_map:
        return serialized_items, False

    cleaned: list[dict] = []
    for it in serialized_items:
        ai_spec = ai_map.get(it["url"])
        if ai_spec:
            cat = ai_spec.get("category", "producto")
            if parsed.target_category in RETAIL_DEPARTMENTS:
                dept = detect_department(f"{it['name']} {cat}")
                if dept != "otros" and dept != parsed.target_category:
                    continue
            elif parsed.target_category in ("laptop", "celular", "tablet") and cat in (
                "accesorio",
                "auriculares",
                "monitor",
                "motherboard",
                "gpu",
                "juguete",
            ):
                continue
            it = {**it, "specs": ai_spec}
        it.pop("raw_specs", None)
        cleaned.append(it)
    return cleaned, True


@router.get("/search/recent")
async def recent_searches(
    request: Request,
    limit: int = Query(default=8, ge=1, le=20),
) -> dict:
    d: Database = request.app.state.db
    return {"items": d.recent_searches(limit=limit)}


@router.get("/search/suggest")
async def search_suggest(
    request: Request,
    q: str = Query(..., min_length=2, max_length=80),
    category: str | None = Query(default=None),
    limit: int = Query(default=10, ge=1, le=15),
) -> dict:
    d: Database = request.app.state.db
    c: CacheBackend = request.app.state.cache
    items = await build_suggestions(
        q,
        db=d,
        cache=c,
        category=category or "all",
        limit=limit,
    )
    return {"query": q.strip(), "items": items}


@router.get("/search")
async def live_search(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
    category: str | None = Query(default=None),
    offset: int = Query(default=0, ge=0, le=500),
) -> dict:
    await _check_rate_limit(request)
    st: Settings = request.app.state.settings
    db: Database = request.app.state.db
    c: CacheBackend = request.app.state.cache
    cat_norm = (category or "all").strip().lower()
    parsed = await parse_query_hybrid(q, st.model, cache=c, category=cat_norm)
    day = _today_lima()
    cache_id = f"{cat_norm}:{parsed.normalized}" if offset == 0 else f"{cat_norm}:{parsed.normalized}:off{offset}"

    cached = await _get_cached_today(c, db, cache_id, day)
    if cached is not None:
        return {**cached, "cached": True}

    sc: AsyncScraper = request.app.state.scraper
    configured: list[StoreCfg] = request.app.state.stores
    all_items: list[Item] = []
    store_stats: list[dict] = []

    stream_kwargs: dict = {"timeout": st.search_timeout}
    if st.serper_api_key and offset == 0:
        stream_kwargs["serper_api_key"] = st.serper_api_key
    if offset > 0:
        stream_kwargs["offset"] = offset

    async for res in sc.search_all_stream(configured, parsed, **stream_kwargs):
        all_items.extend(res.items)
        store_stats.append({
            "store": res.store,
            "count": len(res.items),
            "elapsed_ms": res.elapsed_ms,
            "query_used": res.query_used,
            "error": res.error,
        })

    ranked = rank_items(all_items, parsed)
    serialized = [serialize_match(m) for m in ranked]
    serialized, ai_used = await _apply_ai_specs(serialized, parsed, st, c)
    has_more = any(s["count"] >= 20 for s in store_stats) and offset < 250

    payload = {
        "query": serialize_parsed(parsed),
        "date": day,
        "offset": offset,
        "has_more": has_more,
        "cached": False,
        "ai_organized": ai_used,
        "total": len(serialized),
        "stores": store_stats,
        "items": serialized,
    }
    await _persist_search_results(c, db, cache_id, day, payload, serialized, st.cache_ttl_sec)
    return payload


@router.get("/search/stream")
async def live_search_stream(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
    category: str | None = Query(default=None),
    offset: int = Query(default=0, ge=0, le=500),
) -> StreamingResponse:
    await _check_rate_limit(request)
    st: Settings = request.app.state.settings
    db: Database = request.app.state.db
    c: CacheBackend = request.app.state.cache
    sc: AsyncScraper = request.app.state.scraper
    configured: list[StoreCfg] = request.app.state.stores
    cat_norm = (category or "all").strip().lower()
    parsed = await parse_query_hybrid(q, st.model, cache=c, category=cat_norm)
    day = _today_lima()
    cache_id = f"{cat_norm}:{parsed.normalized}" if offset == 0 else f"{cat_norm}:{parsed.normalized}:off{offset}"

    async def event_gen() -> AsyncIterator[str]:
        live_names = [s.name for s in configured if s.type == "vtex_api" or s.search_url]
        if st.serper_api_key and offset == 0:
            live_names.append("Google Shopping (PE)")
        yield sse_event("parsed", {
            "query": serialize_parsed(parsed),
            "stores": live_names,
        })

        cached = await _get_cached_today(c, db, cache_id, day)
        if cached is not None:
            yield sse_event("cached", {**cached, "cached": True})
            yield sse_event(
                "done",
                {"cached": True, "total": cached.get("total", 0), "has_more": bool(cached.get("has_more"))},
            )
            return

        all_items: list[Item] = []
        raw_counts: list[int] = []
        store_stats: list[dict] = []

        stream_kwargs: dict = {"timeout": st.search_timeout}
        if st.serper_api_key and offset == 0:
            stream_kwargs["serper_api_key"] = st.serper_api_key
        if offset > 0:
            stream_kwargs["offset"] = offset

        async for res in sc.search_all_stream(configured, parsed, **stream_kwargs):
            if await request.is_disconnected():
                return
            all_items.extend(res.items)
            raw_counts.append(len(res.items))
            ranked_store = rank_items(res.items, parsed)
            stat = {
                "store": res.store,
                "count": len(ranked_store),
                "elapsed_ms": res.elapsed_ms,
                "query_used": res.query_used,
                "error": res.error,
            }
            store_stats.append(stat)
            yield sse_event("store_result", {
                **stat,
                "items": [serialize_match(m) for m in ranked_store],
            })

        ranked_all = rank_items(all_items, parsed)
        serialized = [serialize_match(m) for m in ranked_all]
        serialized, ai_used = await _apply_ai_specs(serialized, parsed, st, c)
        if ai_used and not await request.is_disconnected():
            yield sse_event("ai_organized", {"items": serialized})

        has_more = any(cnt >= 20 for cnt in raw_counts) and offset < 250
        payload = {
            "query": serialize_parsed(parsed),
            "date": day,
            "offset": offset,
            "has_more": has_more,
            "cached": False,
            "ai_organized": ai_used,
            "total": len(serialized),
            "stores": store_stats,
            "items": serialized,
        }
        await _persist_search_results(c, db, cache_id, day, payload, serialized, st.cache_ttl_sec)
        yield sse_event("done", {"cached": False, "total": len(serialized), "has_more": has_more})

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


class SearchChatRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=400)
    query: str = ""
    products: list[dict] = Field(default_factory=list)
    history: list[dict[str, str]] = Field(default_factory=list)


@router.post("/search/chat")
async def search_chat(request: Request, body: SearchChatRequest) -> dict:
    await _check_rate_limit(request)
    st: Settings = request.app.state.settings
    return await ask_search_assistant(
        question=body.question,
        products=body.products[:25],
        query=body.query,
        model=st.model,
        history=body.history[-4:],
    )

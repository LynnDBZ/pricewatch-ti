"""Rutas de búsqueda inteligente en vivo (JSON y streaming SSE)."""
from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from ...core.cache import CacheBackend
from ...core.config import Settings, StoreCfg
from ...core.models import Item
from ...scrapers import AsyncScraper
from ...services import parse_query, rank_items
from ..serializers import serialize_match, serialize_parsed, sse_event

router = APIRouter(prefix="/api")


async def _check_rate_limit(request: Request) -> None:
    c: CacheBackend = request.app.state.cache
    ip = request.client.host if request.client else "unknown"
    ok = await c.allow_rate(f"rl:search:{ip}", limit=30, window_sec=60)
    if not ok:
        raise HTTPException(status_code=429, detail="Demasiadas búsquedas seguidas. Espera un minuto.")


@router.get("/search")
async def live_search(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
) -> dict:
    await _check_rate_limit(request)
    st: Settings = request.app.state.settings
    parsed = parse_query(q)
    c: CacheBackend = request.app.state.cache
    cache_key = f"search:{parsed.normalized}"
    cached = await c.get_json(cache_key)
    if cached is not None:
        return {**cached, "cached": True}

    sc: AsyncScraper = request.app.state.scraper
    configured: list[StoreCfg] = request.app.state.stores
    all_items: list[Item] = []
    store_stats: list[dict] = []

    async for res in sc.search_all_stream(configured, parsed, timeout=st.search_timeout):
        all_items.extend(res.items)
        store_stats.append({
            "store": res.store,
            "count": len(res.items),
            "elapsed_ms": res.elapsed_ms,
            "query_used": res.query_used,
            "error": res.error,
        })

    ranked = rank_items(all_items, parsed)
    payload = {
        "query": serialize_parsed(parsed),
        "cached": False,
        "total": len(ranked),
        "stores": store_stats,
        "items": [serialize_match(m) for m in ranked],
    }
    if ranked:
        await c.set_json(cache_key, payload, st.cache_ttl_sec)
    return payload


@router.get("/search/stream")
async def live_search_stream(
    request: Request,
    q: str = Query(..., min_length=2, max_length=160),
) -> StreamingResponse:
    await _check_rate_limit(request)
    st: Settings = request.app.state.settings
    parsed = parse_query(q)
    c: CacheBackend = request.app.state.cache
    sc: AsyncScraper = request.app.state.scraper
    configured: list[StoreCfg] = request.app.state.stores
    cache_key = f"search:{parsed.normalized}"

    async def event_gen() -> AsyncIterator[str]:
        live_names = [s.name for s in configured if s.type == "vtex_api" or s.search_url]
        yield sse_event("parsed", {
            "query": serialize_parsed(parsed),
            "stores": live_names,
        })

        cached = await c.get_json(cache_key)
        if cached is not None:
            yield sse_event("cached", {**cached, "cached": True})
            yield sse_event("done", {"cached": True, "total": cached.get("total", 0)})
            return

        all_items: list[Item] = []
        store_stats: list[dict] = []

        async for res in sc.search_all_stream(configured, parsed, timeout=st.search_timeout):
            if await request.is_disconnected():
                return
            all_items.extend(res.items)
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
        payload = {
            "query": serialize_parsed(parsed),
            "cached": False,
            "total": len(ranked_all),
            "stores": store_stats,
            "items": [serialize_match(m) for m in ranked_all],
        }
        if ranked_all:
            await c.set_json(cache_key, payload, st.cache_ttl_sec)
        yield sse_event("done", {"cached": False, "total": len(ranked_all)})

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

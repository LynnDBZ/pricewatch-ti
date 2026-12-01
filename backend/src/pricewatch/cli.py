from __future__ import annotations

import argparse
import asyncio
import logging
import os
from datetime import datetime
from zoneinfo import ZoneInfo

from .api.serializers import serialize_match, serialize_parsed
from .core.cache import CacheBackend
from .core.config import get_settings, load_stores, resolve_backend_path
from .core.models import Item
from .core.storage import Database
from .scrapers import AsyncScraper, parse_page
from .services import (
    analyze,
    email_configured,
    export_csv,
    generate_report,
    organize_specs_ai,
    parse_query,
    parse_query_hybrid,
    rank_items,
    save_report,
    send_email,
)

log = logging.getLogger("pricewatch")


def today() -> str:
    return datetime.now(ZoneInfo("America/Lima")).date().isoformat()


def _publish(db: Database, day: str, st, args) -> None:
    facts = analyze(db, day, st.drop_threshold, st.window_days)
    rep = generate_report(facts, st.model, use_llm=not getattr(args, "no_llm", False))
    path = save_report(rep.markdown, day)
    export_csv(db)
    print(rep.markdown)
    log.info("Reporte guardado en %s (resumen: %s, descartados: %d)", path, rep.source, rep.rejected)
    if not getattr(args, "no_email", True) and email_configured():
        send_email(f"PriceWatch TI — {day}", rep.markdown)


async def _scrape_all_async(stores, st) -> list:
    cache = CacheBackend(st.redis_url)
    items = []
    async with AsyncScraper(st.request_delay, cache=cache) as sc:
        tasks = [sc.scrape_store(cfg) for cfg in stores]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        for cfg, res in zip(stores, results):
            if isinstance(res, Exception):
                log.error("Falló %s: %s", cfg.name, res)
            else:
                log.info("%s: %d productos extraídos", cfg.name, len(res))
                items.extend(res)
    await cache.close()
    return items


async def _refresh_saved_searches_async(
    db: Database,
    stores,
    st,
    day: str,
    *,
    limit: int = 20,
    use_llm: bool = True,
    scraper: AsyncScraper | None = None,
) -> list[Item]:
    """Re-ejecuta búsquedas guardadas en search_cache para refrescar caché y precios históricos."""
    queries = db.saved_search_queries(limit=limit)
    if not queries:
        log.info("No hay búsquedas guardadas en search_cache para actualizar.")
        return []

    cache = CacheBackend(st.redis_url)
    owns_scraper = scraper is None
    sc = scraper or AsyncScraper(st.request_delay, cache=cache)
    collected: list[Item] = []

    try:
        for entry in queries:
            q_raw = entry["raw"]
            category = entry["category"]
            try:
                if use_llm:
                    parsed = await parse_query_hybrid(q_raw, st.model, cache=cache, category=category)
                else:
                    parsed = parse_query(q_raw, category=category)

                all_items: list[Item] = []
                store_stats: list[dict] = []
                stream_kwargs: dict = {"timeout": st.search_timeout}
                if st.serper_api_key:
                    stream_kwargs["serper_api_key"] = st.serper_api_key

                async for res in sc.search_all_stream(stores, parsed, **stream_kwargs):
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
                ai_used = False
                if serialized and use_llm and os.getenv("GEMINI_API_KEY"):
                    ai_map = await organize_specs_ai(serialized, st.model, cache)
                    if ai_map:
                        ai_used = True
                        serialized = [
                            {**it, "specs": ai_map[it["url"]]} if it["url"] in ai_map else it
                            for it in serialized
                        ]
                for it in serialized:
                    it.pop("raw_specs", None)

                if not serialized:
                    continue

                cache_id = f"{category}:{parsed.normalized}"
                payload = {
                    "query": serialize_parsed(parsed),
                    "date": day,
                    "offset": 0,
                    "has_more": any(s["count"] >= 20 for s in store_stats),
                    "cached": False,
                    "ai_organized": ai_used,
                    "total": len(serialized),
                    "stores": store_stats,
                    "items": serialized,
                }
                db.save_daily_search(cache_id, day, payload, increment_hits=False)
                await cache.set_json(f"search:{day}:{cache_id}", payload, st.cache_ttl_sec)
                for it in serialized:
                    collected.append(
                        Item(
                            store=it["store"],
                            name=it["name"],
                            url=it["url"],
                            price=it["price"],
                            currency=it["currency"],
                            image=it.get("image"),
                        )
                    )
                log.info("Búsqueda actualizada '%s' (%s): %d productos", q_raw, category, len(serialized))
            except Exception as exc:  # noqa: BLE001
                log.warning("Error actualizando búsqueda '%s': %s", q_raw, exc)
    finally:
        if owns_scraper:
            await sc.close()
        await cache.close()

    return collected


def cmd_run(args, st) -> int:
    stores = load_stores()
    items = []
    if args.fixture:
        html = resolve_backend_path(args.fixture).read_text(encoding="utf-8")
        for cfg in stores:
            items += parse_page(html, cfg.start_url, cfg)[0]
    else:
        items = asyncio.run(_scrape_all_async(stores, st))

    day = today()
    with Database(args.db) as db:
        if getattr(args, "refresh_searches", False) and not args.fixture:
            extra_items = asyncio.run(
                _refresh_saved_searches_async(
                    db,
                    stores,
                    st,
                    day,
                    limit=getattr(args, "search_limit", 20),
                    use_llm=not getattr(args, "no_llm", False),
                )
            )
            items.extend(extra_items)

        if not items:
            log.error("No se extrajo ningún producto; no se guarda nada.")
            return 1

        db.save(items, day)
        log.info("Guardados %d precios del %s (%s)", len(items), day, db.backend)
        _publish(db, day, st, args)
    return 0


def cmd_report(args, st) -> int:
    with Database(args.db) as db:
        _publish(db, args.day or today(), st, args)
    return 0


def cmd_serve(args, st) -> int:
    import uvicorn

    uvicorn.run(
        "pricewatch.api:app",
        host=args.host,
        port=args.port,
        reload=args.reload,
    )
    return 0


def main(argv=None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    st = get_settings()
    p = argparse.ArgumentParser(prog="pricewatch", description="PriceWatch TI")
    p.add_argument("--db", default=st.database_url or st.db_path)
    sub = p.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("run", help="scrapea, guarda, analiza y envía el reporte diario")
    r.add_argument("--fixture", help="usar un HTML local en vez de internet")
    r.add_argument("--no-llm", action="store_true")
    r.add_argument("--send-email", dest="no_email", action="store_false", default=True)
    r.add_argument(
        "--refresh-searches",
        action="store_true",
        help="re-ejecuta las búsquedas guardadas en search_cache para actualizar sus precios y caché",
    )
    r.add_argument(
        "--search-limit",
        type=int,
        default=20,
        help="máximo de búsquedas guardadas a refrescar con --refresh-searches (default: 20)",
    )
    r.set_defaults(func=cmd_run)

    rp = sub.add_parser("report", help="regenera el reporte de un día desde la base de datos")
    rp.add_argument("--day")
    rp.add_argument("--no-llm", action="store_true")
    rp.set_defaults(func=cmd_report, no_email=True)

    sv = sub.add_parser("serve", help="inicia la API web FastAPI para el frontend")
    sv.add_argument("--host", default="0.0.0.0")
    sv.add_argument("--port", type=int, default=8000)
    sv.add_argument("--reload", action="store_true")
    sv.set_defaults(func=cmd_serve)

    args = p.parse_args(argv)
    return args.func(args, st)

"""Rutas del catálogo guardado en BD y reporte diario de bajadas."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel

from ...core.cache import CacheBackend
from ...core.config import Settings
from ...core.storage import Database
from ...services import analyze, template_summary

router = APIRouter(prefix="/api")

_SNAPSHOT_TTL_SEC = 7 * 86400


class HistoryLookup(BaseModel):
    urls: list[str]


class ProductSnapshot(BaseModel):
    key: str
    group: dict


@router.get("/drops")
async def get_drops(
    request: Request,
    day: str | None = None,
    limit: int = Query(default=10, ge=1, le=50),
) -> dict:
    d: Database = request.app.state.db
    st: Settings = request.app.state.settings
    target_day = day or d.latest_day()
    if not target_day:
        return {"date": None, "summary": "Sin datos registrados todavía.", "facts": None}
    facts = analyze(d, target_day, st.drop_threshold, st.window_days, top_n=limit)
    return {
        "date": target_day,
        "summary": template_summary(facts),
        "facts": facts,
    }


@router.get("/products")
async def get_products(
    request: Request,
    q: str = "",
    store: str | None = None,
    limit: int = Query(default=60, ge=1, le=200),
) -> dict:
    d: Database = request.app.state.db
    items = d.search_catalog(query=q, store=store, limit=limit)
    return {"total": len(items), "stores": d.list_stores(), "items": items}


@router.post("/products/history")
async def get_products_history(request: Request, body: HistoryLookup) -> dict:
    d: Database = request.app.state.db
    return {"series": d.history_by_urls(body.urls[:30])}


@router.post("/products/snapshot")
async def save_product_snapshot(request: Request, body: ProductSnapshot) -> dict:
    c: CacheBackend = request.app.state.cache
    await c.set_json(f"snapshot:{body.key}", body.group, _SNAPSHOT_TTL_SEC)
    return {"ok": True}


@router.get("/products/snapshot")
async def get_product_snapshot(
    request: Request,
    key: str = Query(..., min_length=1, max_length=300),
) -> dict:
    c: CacheBackend = request.app.state.cache
    group = await c.get_json(f"snapshot:{key}")
    if group is None:
        raise HTTPException(status_code=404, detail="Ficha no encontrada en caché")
    return {"group": group}


@router.get("/products/{product_id}")
async def get_product_detail(request: Request, product_id: int) -> dict:
    d: Database = request.app.state.db
    product = d.get_product(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return product

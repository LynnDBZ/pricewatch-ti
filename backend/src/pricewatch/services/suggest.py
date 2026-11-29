"""Servicio de autocompletado inteligente: índice local fuzzy (SQLite + rapidfuzz) + Google Suggest."""
from __future__ import annotations

import logging
import re

import httpx
from rapidfuzz import fuzz

from ..core.cache import CacheBackend
from ..core.storage import Database

log = logging.getLogger(__name__)

_GOOGLE_SUGGEST_URL = "https://suggestqueries.google.com/complete/search"
_SUGGEST_TTL_SEC = 3600

_CATEGORY_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("monitor", "Monitores", ("monitor", "oled", "ultragear", "odyssey", "hz", "qhd", "4k")),
    ("laptop", "Laptops", ("laptop", "notebook", "macbook", "vivobook", "ideapad", "thinkpad", "zenbook", "victus", "nitro", "legion")),
    ("celular", "Celulares", ("celular", "smartphone", "iphone", "galaxy s", "galaxy a", "poco ", "redmi", "xiaomi ", "motorola", "honor ")),
    ("auriculares", "Audífonos", ("audifono", "audífono", "auricular", "headset", "earbuds", "airpods", "wh-1000", "buds")),
    ("componentes", "Componentes", ("rtx ", "rx ", "ryzen", "core i", "core ultra", "ssd", "nvme", "ram", "ddr4", "ddr5", "placa madre", "fuente", "tarjeta de video", "procesador")),
    ("accesorio", "Accesorios", ("teclado", "mouse", "webcam", "hub", "cargador", "mochila", "mousepad")),
]

_CATEGORY_LABELS: dict[str, str] = {cid: label for cid, label, _ in _CATEGORY_RULES}


def infer_category(text: str) -> tuple[str | None, str | None]:
    """Infiere (category_id, label_es) a partir del nombre del producto."""
    low = f" {text.lower()} "
    for cid, label, keywords in _CATEGORY_RULES:
        if any(kw in low for kw in keywords):
            return cid, label
    return None, None


def _clean_product_title(text: str) -> str:
    """Compacta espacios y recorta títulos excesivamente largos para el dropdown."""
    cleaned = re.sub(r"\s+", " ", text).strip()
    if len(cleaned) > 84:
        cleaned = cleaned[:81].rsplit(" ", 1)[0].rstrip(",.- ") + "..."
    return cleaned


async def fetch_google_suggestions(
    query: str,
    cache: CacheBackend | None = None,
    timeout: float = 2.0,
) -> list[str]:
    """Consulta el endpoint público gratuito de Google Suggest (sin API key)."""
    q_clean = re.sub(r"\s+", " ", query).strip()
    if len(q_clean) < 2:
        return []

    cache_key = f"suggest:google:{q_clean.lower()}"
    if cache is not None:
        cached = await cache.get_json(cache_key)
        if isinstance(cached, list):
            return [str(x) for x in cached]

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(
                _GOOGLE_SUGGEST_URL,
                params={"client": "firefox", "hl": "es", "gl": "pe", "q": q_clean},
                headers={"User-Agent": "Mozilla/5.0"},
            )
            resp.raise_for_status()
            data = resp.json()
            raw_list = data[1] if isinstance(data, list) and len(data) > 1 and isinstance(data[1], list) else []
            suggestions = [str(item).strip() for item in raw_list if isinstance(item, str) and item.strip()]
    except (httpx.HTTPError, ValueError) as exc:
        log.debug("Google Suggest fallback error for %r: %s", q_clean, exc)
        return []

    if cache is not None and suggestions:
        await cache.set_json(cache_key, suggestions, _SUGGEST_TTL_SEC)
    return suggestions


def rank_local_candidates(query: str, candidates: list[str], limit: int = 6) -> list[str]:
    """Ordena candidatos locales con rapidfuzz para tolerar typos y prefijos parciales."""
    q_low = query.strip().lower()
    if len(q_low) < 2 or not candidates:
        return []

    scored: list[tuple[float, str]] = []
    for cand in candidates:
        c_low = cand.lower()
        if c_low == q_low:
            continue
        if q_low in c_low:
            score = 95.0 - min(len(cand), 80) * 0.05
        else:
            partial = fuzz.partial_ratio(q_low, c_low)
            token_set = fuzz.token_set_ratio(q_low, c_low)
            score = max(partial * 0.9, token_set)
        if score >= 58.0:
            scored.append((score, cand))

    scored.sort(key=lambda x: (-x[0], len(x[1])))
    return [cand for _, cand in scored[:limit]]


async def build_suggestions(
    query: str,
    db: Database,
    cache: CacheBackend | None = None,
    category: str = "all",
    limit: int = 10,
) -> list[dict]:
    """Combina sugerencias locales (SQLite + rapidfuzz) con Google Suggest."""
    q_clean = re.sub(r"\s+", " ", query).strip()
    if len(q_clean) < 2:
        return []

    local_candidates = db.suggest_candidates(q_clean, limit=120)
    local_matches = rank_local_candidates(q_clean, local_candidates, limit=max(4, limit // 2))
    google_matches = await fetch_google_suggestions(q_clean, cache=cache)

    cat_norm = (category or "all").strip().lower()
    seen: set[str] = set()
    items: list[dict] = []

    def _push(text: str, source: str) -> None:
        display = _clean_product_title(text)
        key = display.lower()
        if not display or key in seen or key == q_clean.lower():
            return
        seen.add(key)
        inferred_id, inferred_label = infer_category(display)
        if inferred_label is None and cat_norm in _CATEGORY_LABELS:
            inferred_id = cat_norm
            inferred_label = _CATEGORY_LABELS[cat_norm]
        items.append({
            "text": display,
            "category": inferred_label,
            "category_id": inferred_id,
            "source": source,
        })

    for m in local_matches:
        _push(m, "local")
    for g in google_matches:
        _push(g, "google")

    if cat_norm != "all":
        items.sort(key=lambda it: (0 if it["category_id"] == cat_norm else 1))

    return items[:limit]

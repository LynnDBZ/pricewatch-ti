"""Conector autorizado para Google Shopping Perú vía Serper.dev (Falabella, Ripley, etc.)."""
from __future__ import annotations

import logging
import time

import httpx

from ..core.models import Item
from .common import parse_price

log = logging.getLogger(__name__)
SERPER_SHOPPING_URL = "https://google.serper.dev/shopping"


def _normalize_store_name(source: str) -> str:
    s = (source or "").strip()
    if not s:
        return "Google Shopping (PE)"
    low = s.lower()
    aliases = (
        ("falabella", "Falabella"),
        ("ripley", "Ripley"),
        ("hiraoka", "Hiraoka"),
        ("mercado libre", "MercadoLibre"),
        ("mercadolibre", "MercadoLibre"),
        ("sodimac", "Sodimac"),
        ("efe", "Efe"),
        ("curacao", "La Curacao"),
    )
    for needle, label in aliases:
        if needle in low:
            return f"{label} (Shopping)"
    clean = s.removeprefix("www.").removesuffix(".com.pe").removesuffix(".pe").removesuffix(".com")
    return f"{clean or s} (Shopping)"


def parse_serper_shopping(data: dict, currency: str = "PEN") -> list[Item]:
    """Convierte la respuesta JSON de google.serper.dev/shopping en objetos Item."""
    items: list[Item] = []
    for entry in data.get("shopping") or []:
        title = (entry.get("title") or "").strip()
        url = entry.get("link") or ""
        if not title or not url:
            continue
        raw_price = entry.get("price")
        if raw_price is None:
            continue
        try:
            price = float(raw_price) if isinstance(raw_price, (int, float)) else parse_price(str(raw_price))
        except ValueError:
            continue
        if price <= 0:
            continue

        extras: list[str] = []
        if entry.get("delivery"):
            extras.append(str(entry["delivery"]))
        if entry.get("snippet"):
            extras.append(str(entry["snippet"]))

        items.append(Item(
            store=_normalize_store_name(entry.get("source") or ""),
            name=" ".join(title.split()),
            url=url,
            price=price,
            currency=currency,
            image=entry.get("imageUrl"),
            raw_specs=" | ".join(extras) if extras else None,
        ))
    return items


async def fetch_serper_shopping(
    client: httpx.AsyncClient,
    query: str,
    api_key: str,
    timeout: float = 6.0,
) -> tuple[list[Item], int, str | None]:
    """Consulta Google Shopping Perú mediante Serper.dev."""
    t0 = time.perf_counter()
    try:
        resp = await client.post(
            SERPER_SHOPPING_URL,
            headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
            json={"q": query, "gl": "pe", "hl": "es", "num": 20},
            timeout=timeout,
        )
        resp.raise_for_status()
        items = parse_serper_shopping(resp.json(), currency="PEN")
        unique = {i.url: i for i in items}
        return list(unique.values()), int((time.perf_counter() - t0) * 1000), None
    except Exception as exc:  # noqa: BLE001
        log.warning("Error consultando Serper.dev Google Shopping: %s", exc)
        return [], int((time.perf_counter() - t0) * 1000), str(exc)

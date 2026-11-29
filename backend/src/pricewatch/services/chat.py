"""Asistente analista Generative UI acotado a los resultados de búsqueda actuales."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from typing import Any

log = logging.getLogger(__name__)

CHAT_SYSTEM = (
    "Eres el Asistente Analista de PriceWatch PE (comparador retail de Perú). "
    "Recibes la pregunta del usuario y una lista JSON de productos reales encontrados ahora mismo "
    "(cada producto tiene: idx, name, store, price, list_price, card_price, card_name, currency, specs). "
    "Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura: "
    "{"
    '"answer": "Respuesta breve y directa en español (máximo 3 frases) basada solo en los productos recibidos.", '
    '"blocks": ['
    '{"type": "cards", "title": "Recomendaciones", "items": [{"idx": 0, "badge": "Mejor precio", "reason": "Motivo concreto"}]}, '
    '{"type": "chart", "title": "Comparativa de precios", "bars": [{"idx": 0, "label": "Modelo corto (Tienda)", "price": 179.0, "card_price": 169.0, "card_name": "Oh!"}]}, '
    '{"type": "diagram", "title": "Árbol de decisión", "root": "¿Qué priorizas?", "branches": [{"criteria": "Menor precio", "choice": "Modelo", "detail": "S/ 179 · Promart", "idx": 0}]}, '
    '{"type": "table", "title": "Comparativa técnica", "headers": ["Modelo", "Tienda", "Precio", "Specs clave"], "rows": [["...", "...", "...", "..."]]}'
    "]"
    "}. "
    "REGLAS ESTRICTAS: "
    "1) Usa ÚNICAMENTE productos, precios, tiendas y specs de la lista recibida; PROHIBIDO inventar precios, modelos o enlaces. "
    "2) Incluye solo los 1 o 2 bloques visuales más útiles para la pregunta: "
    "- Si piden gráfico o comparar precios -> incluye 'chart' (3 a 5 barras máximo). "
    "- Si piden diagrama, árbol o cómo decidir -> incluye 'diagram' (2 o 3 ramas máximo). "
    "- Si piden recomendaciones o mejores ofertas -> incluye 'cards' (2 o 3 items máximo usando su 'idx' real). "
    "- Si piden tabla o comparar características -> incluye 'table' (3 a 4 filas máximo). "
    "3) Si preguntan por un producto que NO está en la lista, dilo en 'answer' y sugiere buscarlo arriba, con blocks=[]. "
    "4) En 'answer' NO escribas referencias internas como (idx 0) o idx 9; menciona únicamente el nombre del producto."
)


def _compact_context(products: list[dict[str, Any]]) -> list[dict[str, Any]]:
    compact: list[dict[str, Any]] = []
    for idx, p in enumerate(products[:25]):
        specs = p.get("specs") or {}
        attrs = specs.get("attributes") or {}
        if attrs:
            spec_items = [f"{k}: {v}" for k, v in list(attrs.items())[:8] if v]
        else:
            spec_items = [
                f"{k}: {specs[k]}"
                for k in ("cpu", "gpu", "ram", "storage", "screen", "os")
                if specs.get(k)
            ]
        compact.append({
            "idx": idx,
            "name": str(p.get("name") or "")[:110],
            "store": p.get("store") or "",
            "price": p.get("price"),
            "list_price": p.get("list_price"),
            "card_price": p.get("card_price"),
            "card_name": p.get("card_name"),
            "currency": p.get("currency") or "PEN",
            "stores_count": p.get("stores_count", 1),
            "tier": p.get("tier") or "related",
            "specs": spec_items,
        })
    return compact


def _call_gemini_chat(prompt_payload: dict[str, Any], model: str) -> str:
    from google import genai

    client = genai.Client()
    interaction = client.interactions.create(
        model=model,
        system_instruction=CHAT_SYSTEM,
        input=json.dumps(prompt_payload, ensure_ascii=False),
        store=False,
    )
    return (interaction.output_text or "").strip()


def _enrich_product_ref(ref_idx: Any, products: list[dict[str, Any]]) -> dict[str, Any] | None:
    if not isinstance(ref_idx, int) or ref_idx < 0 or ref_idx >= len(products):
        return None
    p = products[ref_idx]
    return {
        "idx": ref_idx,
        "key": p.get("key") or "",
        "name": p.get("name") or "",
        "store": p.get("store") or "",
        "url": p.get("url") or "",
        "image": p.get("image"),
        "price": p.get("price"),
        "list_price": p.get("list_price"),
        "card_price": p.get("card_price"),
        "card_name": p.get("card_name"),
        "currency": p.get("currency") or "PEN",
    }


def _sanitize_blocks(raw_blocks: Any, products: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not isinstance(raw_blocks, list):
        return []
    clean_blocks: list[dict[str, Any]] = []

    for blk in raw_blocks[:3]:
        if not isinstance(blk, dict):
            continue
        btype = blk.get("type")
        title = str(blk.get("title") or "").strip()

        if btype == "cards":
            items = []
            for entry in (blk.get("items") or [])[:4]:
                if not isinstance(entry, dict):
                    continue
                prod = _enrich_product_ref(entry.get("idx"), products)
                if not prod:
                    continue
                items.append({
                    **prod,
                    "badge": str(entry.get("badge") or "Recomendado")[:32],
                    "reason": str(entry.get("reason") or "")[:140],
                })
            if items:
                clean_blocks.append({"type": "cards", "title": title or "Recomendados", "items": items})

        elif btype == "chart":
            bars = []
            for entry in (blk.get("bars") or [])[:6]:
                if not isinstance(entry, dict):
                    continue
                prod = _enrich_product_ref(entry.get("idx"), products)
                if prod:
                    bars.append({
                        "label": str(entry.get("label") or f"{prod['name'][:28]} ({prod['store']})")[:42],
                        "price": float(prod["price"]),
                        "card_price": float(prod["card_price"]) if prod.get("card_price") else None,
                        "card_name": prod.get("card_name"),
                        "currency": prod["currency"],
                    })
            if bars:
                clean_blocks.append({"type": "chart", "title": title or "Comparativa de precios", "bars": bars})

        elif btype == "diagram":
            branches = []
            for entry in (blk.get("branches") or [])[:3]:
                if not isinstance(entry, dict):
                    continue
                prod = _enrich_product_ref(entry.get("idx"), products)
                branches.append({
                    "criteria": str(entry.get("criteria") or "")[:28],
                    "choice": str(entry.get("choice") or (prod["name"][:24] if prod else ""))[:30],
                    "detail": str(entry.get("detail") or (f"S/ {prod['price']:.2f} · {prod['store']}" if prod else ""))[:32],
                    "url": prod["url"] if prod else None,
                    "key": prod["key"] if prod else None,
                })
            if len(branches) >= 2:
                clean_blocks.append({
                    "type": "diagram",
                    "title": title or "Árbol de decisión",
                    "root": str(blk.get("root") or "¿Qué priorizas?")[:40],
                    "branches": branches,
                })

        elif btype == "table":
            headers = [str(h)[:28] for h in (blk.get("headers") or [])[:5]]
            rows = [
                [str(c)[:48] for c in row[: len(headers)]]
                for row in (blk.get("rows") or [])[:5]
                if isinstance(row, list) and row
            ]
            if headers and rows:
                clean_blocks.append({
                    "type": "table",
                    "title": title or "Comparativa técnica",
                    "headers": headers,
                    "rows": rows,
                })

    return clean_blocks


def _fallback_chat_response(products: list[dict[str, Any]]) -> dict[str, Any]:
    if not products:
        return {
            "answer": "No hay productos cargados en esta búsqueda para analizar.",
            "blocks": [],
        }
    top = products[:3]
    bars = [
        {
            "label": f"{str(p.get('name') or '')[:24]} ({p.get('store') or ''})",
            "price": float(p.get("price") or 0),
            "card_price": float(p["card_price"]) if p.get("card_price") else None,
            "card_name": p.get("card_name"),
            "currency": p.get("currency") or "PEN",
        }
        for p in top
        if p.get("price")
    ]
    cards = []
    for idx, p in enumerate(top):
        prod = _enrich_product_ref(idx, products)
        if prod:
            cards.append({
                **prod,
                "badge": "Más barato" if idx == 0 else f"Opción {idx + 1}",
                "reason": f"{prod['currency']} {prod['price']:.2f} en {prod['store']}",
            })
    blocks: list[dict[str, Any]] = []
    if cards:
        blocks.append({"type": "cards", "title": "Opciones destacadas", "items": cards})
    if bars:
        blocks.append({"type": "chart", "title": "Comparativa de precios", "bars": bars})
    return {
        "answer": f"Aquí tienes las {len(top)} opciones principales ordenadas por precio y coincidencia.",
        "blocks": blocks,
    }


async def ask_search_assistant(
    question: str,
    products: list[dict[str, Any]],
    query: str,
    model: str,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Genera una respuesta visual Generative UI usando Gemini sobre los productos actuales."""
    if not products:
        return {
            "answer": "Realiza primero una búsqueda para analizar sus resultados.",
            "blocks": [],
        }
    if not os.getenv("GEMINI_API_KEY"):
        return _fallback_chat_response(products)

    compact_products = _compact_context(products)
    payload = {
        "search_query": query,
        "question": question.strip(),
        "history": (history or [])[-4:],
        "products": compact_products,
    }

    try:
        raw_text = await asyncio.wait_for(
            asyncio.to_thread(_call_gemini_chat, payload, model),
            timeout=10.0,
        )
        m = re.search(r"\{.*\}", raw_text, re.DOTALL)
        if not m:
            return _fallback_chat_response(products)
        data = json.loads(m.group(0))
        answer = re.sub(r"\s*\(\s*idx\s*\d+\s*\)", "", str(data.get("answer") or ""), flags=re.IGNORECASE).strip()
        blocks = _sanitize_blocks(data.get("blocks"), products)
        if not answer and not blocks:
            return _fallback_chat_response(products)
        return {
            "answer": answer or "Resumen visual de los resultados:",
            "blocks": blocks,
        }
    except Exception as exc:  # noqa: BLE001
        log.warning("Fallback en asistente chat (%s): %s", model, exc)
        return _fallback_chat_response(products)

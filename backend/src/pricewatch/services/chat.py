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
    '{"type": "spec_bars", "title": "Comparativa técnica", "models": ["Modelo A", "Modelo B"], "metrics": [{"label": "Procesador", "scores": [85, 92], "notes": ["Snapdragon 8s", "Dimensity 9400"]}, {"label": "Pantalla", "scores": [80, 95], "notes": ["11.2 IPS 3.2K", "AMOLED 120Hz"]}]}, '
    '{"type": "table", "title": "Tabla técnica", "headers": ["Aspecto", "Modelo A", "Modelo B"], "rows": [["Procesador", "...", "..."]]}, '
    '{"type": "suggestions", "title": "Búsquedas sugeridas", "items": [{"query": "tablet xiaomi pad 6", "reason": "Pantalla 144Hz y Snapdragon 870"}]}'
    "]"
    "}. "
    "REGLAS ESTRICTAS: "
    "1) Para precios, tiendas o enlaces de productos locales usa ÚNICAMENTE los de la lista recibida; PROHIBIDO inventar precios en soles o URLs de tiendas. "
    "2) Adapta los bloques visuales (máximo 2) a la intención REAL de la pregunta: "
    "- Si preguntan por características técnicas, comparación técnica, rendimiento, specs o 'cuál es mejor X o Y' SIN pedir precios/ofertas: "
    "es OBLIGATORIO incluir como primer bloque 'spec_bars' (barras horizontales comparativas con puntajes 0-100 y notas cortas para 4-5 aspectos: "
    "Procesador, Pantalla, Memoria, Batería, Extras), SIN columnas de Tienda ni Precio. "
    "Si uno de los modelos comparados no está en la lista actual, igual compáralo en 'spec_bars' usando su ficha real conocida y opcionalmente agrega 'suggestions' como segundo bloque. "
    "Usa 'table' solo si piden explícitamente una tabla. NO incluyas 'chart' de precios ni 'cards' de ofertas. "
    "- Si preguntan por un producto específico de la lista (ej. 'el todino?', 'qué tal la lenovo?') o qué opciones cumplen un criterio "
    "(ej. 'cuál tiene menor grasa', 'cuáles traen S-Pen'): incluye un bloque 'cards' con 1 a 3 productos reales de la lista usando su 'idx' "
    "y título neutro (ej. 'Productos consultados' o 'Opciones relacionadas'). "
    "- Si piden explícitamente precios, ofertas, barato, tarjeta o gráfico -> incluye 'chart' (3 a 5 barras) o 'cards' (2 a 3 items usando su 'idx' real). "
    "- Si piden diagrama, árbol o cómo decidir -> incluye 'diagram' (2 o 3 ramas máximo). "
    "3) Si preguntan en general por un producto, marca o categoría que NO está en la lista actual (sin pedir comparación técnica): "
    "NO digas 'no disponemos en nuestro catálogo' ni 'falta hacer una búsqueda'. "
    "En su lugar, responde brevemente con tu conocimiento general sobre esos modelos (sin inventar precios locales ni URLs) "
    "e incluye un bloque 'suggestions' con 1 a 3 consultas de MODELOS ESPECÍFICOS (campo 'query' con marca + modelo/línea exacta, "
    "ej. 'lenovo ideapad slim 3', 'hp 15 ryzen 3', 'tablet samsung tab s11'). "
    "PROHIBIDO incluir precios, presupuestos o palabras ambiguas en 'query' (nunca escribas '2000 soles', 'barato', 'económica', 'presupuesto' ni 'calidad precio'). "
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


_PRICE_INTENT_RE = re.compile(
    r"\b(?:precio|precios|barat[oa]s?|econ[oó]mic[oa]s?|oferta|ofertas|descuento|"
    r"tarjeta|costo|cuesta|vale|gr[aá]fico|presupuesto|soles)\b",
    re.IGNORECASE,
)


_RECOMMEND_INTENT_RE = re.compile(r"\b(?:conviene|recomienda\w*|elegir)\b", re.IGNORECASE)
_TECH_ONLY_RE = re.compile(
    r"\b(?:comparaci[oó]n\s+t[eé]cnica|especificaciones|procesador|pantalla|bater[ií]a|ram)\b|"
    r"cu[aá]l\s+es\s+mejor\s+.+\s+o\s+",
    re.IGNORECASE,
)
_VAGUE_SUGGESTION_RE = re.compile(
    r"(?:\b(?:s/?\.?\s*\d+|\d+\s*(?:mil\s+)?(?:soles?|pen|usd|d[oó]lares?)|"
    r"presupuesto|barat[oa]s?|econ[oó]mic[oa]s?|calidad\s*precio|menos\s+de|"
    r"alrededor\s+de|gama\s+(?:baja|media|alta)|de\s+entrada)\b)",
    re.IGNORECASE,
)


def _sanitize_blocks(
    raw_blocks: Any,
    products: list[dict[str, Any]],
    question: str = "",
) -> list[dict[str, Any]]:
    if not isinstance(raw_blocks, list):
        return []
    clean_blocks: list[dict[str, Any]] = []
    wants_price = bool(_PRICE_INTENT_RE.search(question)) if question else True
    is_tech_only = bool(question and _TECH_ONLY_RE.search(question) and not wants_price)

    for blk in raw_blocks[:3]:
        if not isinstance(blk, dict):
            continue
        btype = blk.get("type")
        title = str(blk.get("title") or "").strip()

        if btype == "chart" and not wants_price:
            continue
        if btype == "cards" and is_tech_only and not _RECOMMEND_INTENT_RE.search(question):
            continue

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

        elif btype == "spec_bars":
            models = [str(m).strip()[:26] for m in (blk.get("models") or [])[:3] if str(m).strip()]
            metrics = []
            for entry in (blk.get("metrics") or [])[:6]:
                if not isinstance(entry, dict):
                    continue
                label = str(entry.get("label") or "").strip()[:24]
                raw_scores = entry.get("scores") or []
                raw_notes = entry.get("notes") or []
                if not label or not isinstance(raw_scores, list) or len(raw_scores) < len(models):
                    continue
                scores: list[int] = []
                for sc in raw_scores[: len(models)]:
                    try:
                        val = round(float(sc))
                    except (TypeError, ValueError):
                        val = 50
                    scores.append(max(5, min(100, val)))
                notes = [
                    str(raw_notes[i])[:26] if i < len(raw_notes) and raw_notes[i] else ""
                    for i in range(len(models))
                ]
                metrics.append({"label": label, "scores": scores, "notes": notes})
            if len(models) >= 2 and metrics:
                clean_blocks.append({
                    "type": "spec_bars",
                    "title": title or "Comparativa técnica",
                    "models": models,
                    "metrics": metrics,
                })

        elif btype == "table":
            headers = [str(h)[:32] for h in (blk.get("headers") or [])[:5]]
            rows = [
                [str(c)[:72] for c in row[: len(headers)]]
                for row in (blk.get("rows") or [])[:6]
                if isinstance(row, list) and row
            ]
            if headers and rows:
                clean_blocks.append({
                    "type": "table",
                    "title": title or "Comparativa técnica",
                    "headers": headers,
                    "rows": rows,
                })

        elif btype == "suggestions":
            sugg_items = []
            for entry in (blk.get("items") or [])[:4]:
                if not isinstance(entry, dict):
                    continue
                q_text = str(entry.get("query") or "").strip()[:80]
                if len(q_text) < 2 or _VAGUE_SUGGESTION_RE.search(q_text):
                    continue
                sugg_items.append({
                    "query": q_text,
                    "reason": str(entry.get("reason") or "")[:120],
                })
            if sugg_items:
                clean_blocks.append({
                    "type": "suggestions",
                    "title": title or "Búsquedas sugeridas",
                    "items": sugg_items,
                })

    return clean_blocks


def _fallback_chat_response(
    products: list[dict[str, Any]],
    question: str = "",
) -> dict[str, Any]:
    if not products:
        clean_q = re.sub(r"[^\w\sáéíóúñÁÉÍÓÚÑ-]", " ", question).strip()
        words = [w for w in clean_q.split() if len(w) >= 3][:4]
        suggested = " ".join(words) if len(words) >= 2 else clean_q[:60]
        blocks = (
            [{
                "type": "suggestions",
                "title": "Búsquedas sugeridas",
                "items": [{"query": suggested, "reason": "Consultar precios en tiendas peruanas"}],
            }]
            if len(suggested) >= 2
            else []
        )
        return {
            "answer": "Aquí tienes una búsqueda sugerida para consultar precios y stock actual en las tiendas.",
            "blocks": blocks,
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
    if not os.getenv("GEMINI_API_KEY"):
        return _fallback_chat_response(products, question)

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
            return _fallback_chat_response(products, question)
        data = json.loads(m.group(0))
        answer = re.sub(r"\s*\(\s*idx\s*\d+\s*\)", "", str(data.get("answer") or ""), flags=re.IGNORECASE).strip()
        blocks = _sanitize_blocks(data.get("blocks"), products, question)
        if not answer and not blocks:
            return _fallback_chat_response(products, question)
        return {
            "answer": answer or "Resumen visual de los resultados:",
            "blocks": blocks,
        }
    except Exception as exc:  # noqa: BLE001
        log.warning("Fallback en asistente chat (%s): %s", model, exc)
        return _fallback_chat_response(products, question)

from __future__ import annotations

import json

from ..services.matcher import MatchedItem, ParsedQuery


def serialize_parsed(parsed: ParsedQuery) -> dict:
    return {
        "raw": parsed.raw,
        "core_query": parsed.core_query,
        "fallback_query": parsed.fallback_query,
        "specs": [s.label for s in parsed.specs],
    }


def serialize_match(m: MatchedItem) -> dict:
    return {
        "store": m.item.store,
        "name": m.item.name,
        "url": m.item.url,
        "price": m.item.price,
        "currency": m.item.currency,
        "image": m.item.image,
        "score": m.score,
        "match_tier": m.match_tier,
        "matched_specs": list(m.matched_specs),
        "missing_specs": list(m.missing_specs),
        "raw_specs": m.item.raw_specs,
        "specs": m.specs.to_dict(),
    }


def sse_event(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

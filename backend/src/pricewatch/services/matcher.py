"""Búsqueda inteligente: normaliza consultas largas de modelos y puntúa coincidencias."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

from rapidfuzz import fuzz

from ..core.cache import CacheBackend
from ..core.models import Item
from .specs import (
    RETAIL_DEPARTMENTS,
    ProductSpecs,
    detect_category,
    detect_department,
    extract_specs_fast,
)

log = logging.getLogger(__name__)

ACCESSORY_WORDS = {
    "mochila", "funda", "maletin", "cargador", "cable", "adaptador", "soporte",
    "base", "cooler", "enfriador", "ventilador", "estuche", "protector", "mica",
    "vidrio", "rack", "brazo", "hub", "dock", "pad", "limpiador", "repuesto",
    "case", "carcasa", "sleeve", "mesa", "teclado", "mouse", "audifono",
    "audifonos", "auricular", "auriculares", "parlante", "bateria", "skin",
    "monitor", "motherboard", "silla", "correa", "tinta", "botella",
    "cartucho", "toner", "control", "remoto", "fuente",
}

TOY_WORDS = {
    "juguete", "juguetes", "aprendizaje", "didactico", "didactica", "infantil",
    "bebe", "fisher-price", "fisher", "vtech", "peluche", "muneco", "muneca",
    "musical",
}

KNOWN_BRANDS = {
    "lenovo", "hp", "asus", "acer", "dell", "msi", "apple", "huawei", "samsung",
    "xiaomi", "redmi", "poco", "motorola", "honor", "lg", "sony", "panasonic",
    "hisense", "tcl", "philips", "bosch", "electrolux", "mabe", "whirlpool",
    "nintendo", "playstation", "xbox", "logitech", "razer", "hyperx",
}

TECH_SPEC_SIGNAL_RE = re.compile(
    r"\b(?:core\s*i[3579]|core\s*ultra|ryzen\s*[3579]|celeron|athlon|pentium|"
    r"snapdragon|dimensity|helio|exynos|m[1-4](?:\s*(?:pro|max|ultra))?|"
    r"\d+\s*gb\s*(?:ram|ddr\d?|ssd|rom)|ssd|nvme|rtx\s*\d+|gtx\s*\d+|"
    r"windows\s*1[01]|macos|fhd|qhd|4k|uhd|oled|qled|amoled|120hz|144hz|165hz)\b"
)

STORE_ACCESSORY_CAT_RE = re.compile(r"\b(?:accesorios?|juguetes?|infantil(?:es)?|mochilas?|bolsos?)\b")

CHEAP_INTENT_WORDS = {"barato", "barata", "economico", "economica", "usado", "usada", "economicos"}

FILLER_WORDS = {
    "de", "para", "con", "en", "y", "el", "la", "los", "las", "un", "una",
    "ram", "ssd", "hdd", "nvme", "rom", "fhd", "uhd", "ips", "oled", "hz",
    "gb", "tb", "mb",
}

CATEGORY_WORDS = {
    "laptop", "laptops", "notebook", "notebooks", "ultrabook", "portatil", "portatiles",
    "celular", "celulares", "smartphone", "telefono", "telefonos",
    "smartwatch", "smartwatches", "reloj", "relojes",
    "televisor", "televisores", "lavadora", "refrigeradora", "impresora",
    "cuaderno", "cuadernos", "mochila", "mochilas", "escritorio", "silla",
    "zapatilla", "zapatillas", "equipo", "sonido",
    "audifono", "audifonos", "auricular", "auriculares",
    "tablet", "tablets", "monitor", "monitores", "tv",
}

# Patrones dinámicos por familia/unidad (aplican a cualquier categoría sin listas fijas de modelos)
DYNAMIC_FAMILY_PATTERNS: list[tuple[re.Pattern[str], Any]] = [
    (
        re.compile(r"\b(?:core\s*)?(?:ultra\s*|u)(\d+)\b"),
        lambda n: (f"Ultra {n}", (f"ultra {n}", f"u{n}", f"core ultra {n}")),
    ),
    (
        re.compile(r"\b(?:core\s*)?i([3579])\b"),
        lambda n: (f"Core i{n}", (f"i{n}", f"core i{n}")),
    ),
    (
        re.compile(r"\b(?:ryzen\s*|r)([3579])\b"),
        lambda n: (f"Ryzen {n}", (f"ryzen {n}", f"r{n}")),
    ),
    (
        re.compile(r"\b(?:windows|win|w)\s*(1[01])\b"),
        lambda n: (f"Windows {n}", (f"w{n}", f"win{n}", f"win {n}", f"windows {n}")),
    ),
]

GPU_RE = re.compile(r"\b((?:rtx|gtx|rx)\s*\d{3,4}(?:\s*(?:ti|super|xt|m))?)\b")
APPLE_CHIP_RE = re.compile(r"\b(m[1-9](?:\s*(?:pro|max|ultra))?)\b")
UNIT_SPEC_RE = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(gb|tb|mb|kg|litros?|lt|ml|watts?|w|hz|mp|mah|btu|hojas|pulgadas?|pulg|cm|mm|rpm)\b"
)
TECH_FEATURE_RE = re.compile(
    r"\b(4k|8k|uhd|qhd|fhd|full\s+hd|oled|qled|mini\s+led|amoled|ips|smart\s+tv|inverter|no\s+frost|5g)\b"
)
OS_TOKEN_RE = re.compile(r"\b(?:w10|w11|win10|win11|windows)\b")
CPU_SHORT_RE = re.compile(r"\b(?:u\d+|i[3579]|r[3579]|ultra)\b")


def normalize_text(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    s = re.sub(r"(\d+)\s+(gb|tb|mb|kg|hz|mp|mah|w|btu|cm|mm)\b", r"\1\2", s)
    s = re.sub(r"[^a-z0-9.+/-]+", " ", s)
    return " ".join(s.split())


@dataclass(frozen=True)
class SpecRequirement:
    label: str
    aliases: tuple[str, ...]


@dataclass(frozen=True)
class ParsedQuery:
    raw: str
    normalized: str
    core_query: str
    fallback_query: str | None
    core_tokens: tuple[str, ...]
    specs: tuple[SpecRequirement, ...] = field(default_factory=tuple)
    allow_accessories: bool = False
    allow_toys: bool = False
    allow_cheap: bool = False
    target_category: str = "producto"


@dataclass(frozen=True)
class MatchedItem:
    item: Item
    score: float
    match_tier: str  # "exact" | "similar" | "related"
    matched_specs: tuple[str, ...]
    missing_specs: tuple[str, ...]
    specs: ProductSpecs = field(default_factory=ProductSpecs)


def parse_query(raw: str, category: str | None = None) -> ParsedQuery:
    """Extrae el modelo núcleo para consultar tiendas y las especificaciones para rankear."""
    norm = normalize_text(raw)
    specs: list[SpecRequirement] = []
    seen_labels: set[str] = set()

    def add_spec(label: str, aliases: tuple[str, ...]) -> None:
        if label not in seen_labels:
            seen_labels.add(label)
            specs.append(SpecRequirement(label=label, aliases=aliases))

    for pat, builder in DYNAMIC_FAMILY_PATTERNS:
        for m in pat.finditer(norm):
            label, aliases = builder(m.group(1))
            add_spec(label, aliases)

    for m in GPU_RE.finditer(norm):
        gpu = " ".join(m.group(1).split())
        compact = gpu.replace(" ", "")
        add_spec(gpu.upper(), (gpu, compact))

    for m in APPLE_CHIP_RE.finditer(norm):
        chip = " ".join(m.group(1).split())
        add_spec(chip.upper(), (chip,))

    for m in UNIT_SPEC_RE.finditer(norm):
        num, unit = m.group(1), m.group(2)
        compact = f"{num}{unit}"
        spaced = f"{num} {unit}"
        aliases: list[str] = [compact, spaced]
        if unit == "tb" and num.isdigit():
            n = int(num)
            aliases.extend([f"{n * 1000}gb", f"{n * 1024}gb"])
        elif unit in ("pulg", "pulgada", "pulgadas"):
            aliases.extend([f"{num} pulgadas", f"{num} pulg", f'{num}"', f"{num}'"])
        elif unit in ("litro", "litros", "lt"):
            aliases.extend([f"{num}l", f"{num} l", f"{num} litros", f"{num} lt"])
        elif unit in ("watt", "watts", "w"):
            aliases.extend([f"{num}w", f"{num} w", f"{num} watts"])
        label = f"{num} {unit}" if unit in ("hojas", "pulg", "pulgada", "pulgadas", "litros", "litro") else f"{num}{unit.upper()}"
        add_spec(label, tuple(dict.fromkeys(aliases)))

    for m in TECH_FEATURE_RE.finditer(norm):
        feat = " ".join(m.group(1).split())
        add_spec(feat.upper(), tuple(dict.fromkeys((feat, feat.replace(" ", "")))))

    tokens = norm.split()
    detected = detect_category(raw)
    target_category = category if (category and category != "all") else detected
    explicit_accessory = any(t in ACCESSORY_WORDS for t in tokens)
    allow_toys = any(t in TOY_WORDS for t in tokens)
    allow_cheap = any(t in CHEAP_INTENT_WORDS for t in tokens)
    allow_accessories = (
        target_category in ("accesorio", "auriculares", "monitor", "motherboard", "gpu")
        or explicit_accessory
    )

    stripped: list[str] = []
    for tok in tokens:
        if tok in FILLER_WORDS:
            continue
        if UNIT_SPEC_RE.fullmatch(tok) or OS_TOKEN_RE.fullmatch(tok) or CPU_SHORT_RE.fullmatch(tok):
            continue
        if tok in {"core", "intel", "amd"} and len(tokens) > 3:
            continue
        stripped.append(tok)

    model_tokens = [t for t in stripped if t not in CATEGORY_WORDS]
    if len(model_tokens) >= 2:
        no_gpu = [
            t for t in model_tokens
            if t not in {"rtx", "gtx", "rx", "ti", "super"} and not re.fullmatch(r"\d{4}", t)
        ]
        core_list = no_gpu[:5] if len(no_gpu) >= 2 else model_tokens[:5]
    elif stripped:
        core_list = stripped[:5]
    else:
        core_list = tokens[:5]

    core_query = " ".join(core_list) if core_list else norm
    fallback_query = " ".join(core_list[:2]) if len(core_list) > 2 else None

    return ParsedQuery(
        raw=raw.strip(),
        normalized=norm,
        core_query=core_query,
        fallback_query=fallback_query,
        core_tokens=tuple(core_list),
        specs=tuple(specs),
        allow_accessories=allow_accessories,
        allow_toys=allow_toys,
        allow_cheap=allow_cheap,
        target_category=target_category,
    )


def _has_prepositional_core_noun(title_norm: str, core_tokens: tuple[str, ...]) -> bool:
    """Detecta si el sustantivo núcleo aparece solo tras 'para'/'de'/'compatible con' (ej. soporte de laptop)."""
    nouns = [t for t in core_tokens if t in CATEGORY_WORDS]
    if not nouns:
        return False
    first_three = set(title_norm.split()[:3])
    for noun in nouns:
        prep_pat = re.compile(
            r"\b(?:para|de|p/|compatible\s+con|apto\s+para)\s+(?:tu\s+|la\s+|el\s+|un\s+|una\s+)?"
            + re.escape(noun)
            + r"s?\b"
        )
        if not prep_pat.search(title_norm):
            continue
        # Si el sustantivo aparece al inicio sin preposición (ej. "Laptop Lenovo de 15"), es producto real
        if noun in first_three or f"{noun}s" in first_three:
            continue
        stripped_prep = prep_pat.sub(" ", title_norm)
        if not _contains_alias(stripped_prep, noun):
            return True
    return False


def _has_tech_specs(specs: ProductSpecs, full_norm: str) -> bool:
    if specs.cpu or specs.gpu or specs.ram or specs.storage or specs.os:
        return True
    return bool(TECH_SPEC_SIGNAL_RE.search(full_norm))


def _contains_alias(text: str, alias: str) -> bool:
    pattern = r"(?<![a-z0-9])" + re.escape(alias) + r"(?![a-z0-9])"
    return bool(re.search(pattern, text))


def score_item(item: Item, parsed: ParsedQuery) -> MatchedItem | None:
    """Evalúa qué tan bien coincide un producto de tienda con la búsqueda del usuario."""
    title_norm = normalize_text(item.name)
    full_norm = f"{title_norm} {normalize_text(item.raw_specs or '')}".strip()
    title_words = set(title_norm.split())
    item_specs = extract_specs_fast(item.name, item.raw_specs)

    # Descartar componentes o periféricos de otra categoría cuando el usuario busca o filtra una categoría
    if parsed.target_category in RETAIL_DEPARTMENTS:
        item_dept = detect_department(f"{item.name} {item.raw_specs or ''}")
        if item_dept != "otros" and item_dept != parsed.target_category:
            return None
    elif parsed.target_category in ("laptop", "celular", "tablet"):
        if item_specs.category in {"auriculares", "monitor", "motherboard", "gpu", "accesorio"}:
            return None
        if item_specs.category != parsed.target_category and item_specs.category != "producto":
            return None
    elif parsed.target_category in ("monitor", "auriculares", "accesorio", "motherboard", "gpu"):
        if item_specs.category != parsed.target_category:
            return None
    elif (
        parsed.target_category == "componentes" and item_specs.category not in ("motherboard", "gpu")
    ) or (
        parsed.target_category != "producto"
        and parsed.target_category != "componentes"
        and item_specs.category != "producto"
        and item_specs.category != parsed.target_category
    ):
        return None

    if not parsed.allow_accessories and (title_words & ACCESSORY_WORDS):
        first_words = title_norm.split()[:3]
        if any(w in ACCESSORY_WORDS for w in first_words):
            return None

    core_hits = sum(1 for t in parsed.core_tokens if _contains_alias(title_norm, t))
    core_ratio = core_hits / len(parsed.core_tokens) if parsed.core_tokens else 0.0
    fuzzy_ratio = fuzz.token_set_ratio(parsed.core_query, title_norm) / 100.0

    matched_specs: list[str] = []
    missing_specs: list[str] = []
    for spec in parsed.specs:
        if any(_contains_alias(full_norm, a) for a in spec.aliases):
            matched_specs.append(spec.label)
        else:
            missing_specs.append(spec.label)

    spec_ratio = len(matched_specs) / len(parsed.specs) if parsed.specs else 1.0

    if parsed.specs:
        score = (core_ratio * 55.0) + (fuzzy_ratio * 15.0) + (spec_ratio * 30.0)
    else:
        score = (core_ratio * 75.0) + (fuzzy_ratio * 25.0)

    if core_ratio < 0.34 and fuzzy_ratio < 0.55:
        return None

    # Regla 3: señales positivas de producto real (posición de núcleo, specs técnicas, marca)
    first_three_list = title_norm.split()[:3]
    if any(_contains_alias(" ".join(first_three_list), t) for t in parsed.core_tokens):
        score += 18.0
    if _has_tech_specs(item_specs, full_norm):
        score += 25.0
    if title_words & KNOWN_BRANDS or (set(full_norm.split()) & KNOWN_BRANDS):
        score += 12.0

    # Verificar bigramas de modelo cuando hay un número corto de generación (ej. "watch 5", "iphone 15")
    # para no confundir "Watch 6 ... 5 ATM" con "Watch 5".
    model_bigrams = [
        f"{parsed.core_tokens[i - 1]} {t}"
        for i, t in enumerate(parsed.core_tokens)
        if i > 0 and t.isdigit() and len(t) <= 2 and int(t) <= 25
    ]
    has_model_bigram = all(_contains_alias(title_norm, bg) for bg in model_bigrams)

    # Exigir código alfanumérico de modelo (ej. g16, xm5) para considerar similar/exacta
    model_codes = [t for t in parsed.core_tokens if any(ch.isdigit() for ch in t)]
    has_model_code = all(_contains_alias(title_norm, mc) for mc in model_codes) and has_model_bigram

    if model_bigrams and not has_model_bigram:
        score = min(score, 74.0)

    # Reglas 1 y 2: degradar accesorios/juguetes y frases preposicionales ('para/de laptop') a related
    title_head_words = set(title_norm.split("+")[0].split())
    raw_specs_norm = normalize_text(item.raw_specs or "")
    is_prep_accessory = not parsed.allow_accessories and _has_prepositional_core_noun(
        title_norm, parsed.core_tokens
    )
    is_dict_accessory = not parsed.allow_accessories and bool(
        (title_head_words & ACCESSORY_WORDS) or STORE_ACCESSORY_CAT_RE.search(raw_specs_norm)
    )
    is_toy = not parsed.allow_toys and bool(
        (title_head_words & TOY_WORDS)
        or (set(raw_specs_norm.split()) & TOY_WORDS)
        or re.search(r"\b(?:juguetes?|infantil(?:es)?)\b", full_norm)
    )

    forced_related = False
    if is_prep_accessory:
        score -= 45.0
        forced_related = True
    if is_dict_accessory or is_toy:
        score -= 50.0
        forced_related = True

    score = round(max(0.0, min(100.0, score)), 1)

    if forced_related:
        tier = "related"
    elif core_ratio >= 0.99 and has_model_bigram and (not parsed.specs or (spec_ratio >= 0.8 and len(missing_specs) <= 1)):
        tier = "exact"
    elif has_model_code and (core_ratio >= 0.66 or fuzzy_ratio >= 0.78) or not model_codes and (core_ratio >= 0.66 or fuzzy_ratio >= 0.78):
        tier = "similar"
    else:
        tier = "related"

    return MatchedItem(
        item=item,
        score=score,
        match_tier=tier,
        matched_specs=tuple(matched_specs),
        missing_specs=tuple(missing_specs),
        specs=item_specs,
    )


def rank_items(items: list[Item], parsed: ParsedQuery) -> list[MatchedItem]:
    """Filtra y ordena productos por relevancia (tier -> score -> specs -> cobertura -> precio)."""
    tier_rank = {"exact": 0, "similar": 1, "related": 2}
    ranked: list[MatchedItem] = []
    for it in items:
        m = score_item(it, parsed)
        if m is not None:
            ranked.append(m)

    # Regla 4: detector estadístico de outliers de precio (< 15% de la mediana cuando mediana >= S/ 400)
    prices = sorted(m.item.price for m in ranked if m.item.price > 0)
    if len(prices) >= 3 and not parsed.allow_accessories and not parsed.allow_toys and not parsed.allow_cheap:
        median_price = prices[len(prices) // 2]
        if median_price >= 400.0:
            cutoff = median_price * 0.15
            adjusted: list[MatchedItem] = []
            for m in ranked:
                if 0 < m.item.price < cutoff:
                    adjusted.append(
                        MatchedItem(
                            item=m.item,
                            score=round(max(0.0, m.score - 35.0), 1),
                            match_tier="related",
                            matched_specs=m.matched_specs,
                            missing_specs=m.missing_specs,
                            specs=m.specs,
                        )
                    )
                else:
                    adjusted.append(m)
            ranked = adjusted

    # Conteo de tiendas distintas por modelo normalizado/canónico
    stores_by_model: dict[str, set[str]] = {}
    for m in ranked:
        key = m.specs.canonical_model or normalize_text(m.item.name)
        stores_by_model.setdefault(key, set()).add(m.item.store)

    def _sort_key(m: MatchedItem) -> tuple[int, float, int, int, float]:
        key = m.specs.canonical_model or normalize_text(m.item.name)
        has_specs = 1 if (m.specs.cpu or m.specs.gpu or m.specs.ram or m.specs.storage or m.specs.os) else 0
        store_cnt = len(stores_by_model.get(key, ()))
        return (
            tier_rank[m.match_tier],
            -m.score,
            -has_specs,
            -store_cnt,
            m.item.price,
        )

    ranked.sort(key=_sort_key)
    return ranked


_NL_INTENT_WORDS = {
    "quiero", "busco", "necesito", "recomienda", "barata", "barato",
    "economica", "economico", "mejor", "buena", "bueno", "ideal", "oferta",
}

_QUERY_PARSE_SYSTEM = (
    "Eres un extractor Zero-Shot de intención de búsqueda para tiendas retail de Perú. "
    "Recibes una consulta libre de usuario y devuelves ÚNICAMENTE un JSON válido: "
    '{"core_query": "marca y producto/modelo limpio sin relleno (2 a 4 palabras)", '
    '"specs": ["especificación1", "especificación2"], '
    '"department": "tecnologia|celulares|tv_gaming|electrohogar|hogar|oficina|supermercado|moda_deportes|all"}. '
    "REGLAS: "
    "1) En core_query conserva el tipo de producto/marca/modelo esencial en español claro (ej. 'refrigeradora lg', 'celular samsung'). "
    "2) En specs pon medidas/atributos concretos presentes en la consulta (ej. '400 litros', 'No Frost', '256GB', '5G'). "
    "3) No inventes datos que el usuario no escribió."
)


def _should_use_llm_query_parser(raw_norm: str) -> bool:
    tokens = raw_norm.split()
    if len(tokens) >= 6:
        return True
    return any(t in _NL_INTENT_WORDS for t in tokens)


def _call_gemini_query_parse(raw: str, model: str) -> str:
    from google import genai

    client = genai.Client()
    interaction = client.interactions.create(
        model=model,
        system_instruction=_QUERY_PARSE_SYSTEM,
        input=raw.strip(),
        store=False,
    )
    return (interaction.output_text or "").strip()


async def parse_query_hybrid(
    raw: str,
    model: str,
    cache: CacheBackend | None = None,
    category: str | None = None,
) -> ParsedQuery:
    """Combina LLM Zero-Shot (solo en consultas largas/naturales) con reglas deterministas."""
    base = parse_query(raw, category=category)
    if not os.getenv("GEMINI_API_KEY") or not _should_use_llm_query_parser(base.normalized):
        return base

    cat_norm = (category or "all").strip().lower()
    cache_key = f"qparse:ai:{cat_norm}:{base.normalized}"
    parsed_ai: dict | None = None
    if cache is not None:
        cached = await cache.get_json(cache_key)
        if isinstance(cached, dict):
            parsed_ai = cached

    if parsed_ai is None:
        try:
            raw_text = await asyncio.wait_for(
                asyncio.to_thread(_call_gemini_query_parse, raw, model),
                timeout=3.5,
            )
            m = re.search(r"\{.*\}", raw_text, re.DOTALL)
            if m:
                parsed_ai = json.loads(m.group(0))
                if cache is not None and isinstance(parsed_ai, dict):
                    await cache.set_json(cache_key, parsed_ai, ttl_sec=86400)
        except Exception as exc:  # noqa: BLE001
            log.debug("Fallback determinista en parse_query_hybrid (%r): %s", raw, exc)
            return base

    if not isinstance(parsed_ai, dict):
        return base

    ai_core = str(parsed_ai.get("core_query") or "").strip()
    ai_specs_raw = parsed_ai.get("specs") or []
    ai_specs = [str(s).strip() for s in ai_specs_raw if isinstance(s, str) and s.strip()]
    ai_dept = str(parsed_ai.get("department") or "").strip().lower()

    if not ai_core:
        return base

    effective_cat = category
    if (not category or category == "all") and ai_dept in RETAIL_DEPARTMENTS:
        effective_cat = ai_dept

    core_parsed = parse_query(ai_core, category=effective_cat)
    specs_parsed = parse_query(" ".join(ai_specs), category=effective_cat) if ai_specs else core_parsed

    # Incorporar specs extraídas por unidades/patrones y las textuales devueltas por Gemini
    specs_list = list(core_parsed.specs)
    seen = {s.label.lower() for s in specs_list}
    for sp_req in specs_parsed.specs:
        if sp_req.label.lower() not in seen:
            seen.add(sp_req.label.lower())
            specs_list.append(sp_req)
    for sp in ai_specs:
        sp_norm = normalize_text(sp)
        if sp_norm and sp.lower() not in seen and sp_norm not in core_parsed.core_tokens:
            seen.add(sp.lower())
            specs_list.append(SpecRequirement(label=sp, aliases=(sp_norm, sp_norm.replace(" ", ""))))

    return ParsedQuery(
        raw=base.raw,
        normalized=base.normalized,
        core_query=core_parsed.core_query or base.core_query,
        fallback_query=core_parsed.fallback_query,
        core_tokens=core_parsed.core_tokens or base.core_tokens,
        specs=tuple(specs_list),
        allow_accessories=core_parsed.allow_accessories,
        target_category=core_parsed.target_category,
    )

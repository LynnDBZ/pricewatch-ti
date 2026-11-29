"""Búsqueda inteligente: normaliza consultas largas de modelos y puntúa coincidencias."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from rapidfuzz import fuzz

from ..core.models import Item
from .specs import ProductSpecs, detect_category, extract_specs_fast

ACCESSORY_WORDS = {
    "mochila", "funda", "maletin", "cargador", "cable", "adaptador", "soporte",
    "base", "cooler", "estuche", "protector", "mica", "case", "carcasa",
    "teclado", "mouse", "audifono", "audifonos", "auricular", "auriculares",
    "parlante", "bateria", "skin", "monitor", "motherboard", "silla",
}

FILLER_WORDS = {
    "de", "para", "con", "en", "y", "el", "la", "los", "las", "un", "una",
    "ram", "ssd", "hdd", "nvme", "rom", "fhd", "uhd", "ips", "oled", "hz",
    "gb", "tb", "mb",
}

CATEGORY_WORDS = {
    "laptop", "laptops", "notebook", "notebooks", "ultrabook", "portatil", "portatiles",
    "celular", "celulares", "smartphone", "telefono", "telefonos",
    "equipo", "sonido", "audifono", "audifonos", "auricular", "auriculares",
    "tablet", "monitor", "tv",
}

SPEC_SYNONYMS: list[tuple[re.Pattern[str], str, tuple[str, ...]]] = [
    (re.compile(r"\b(?:core\s*)?ultra\s*9\b|\bu9\b"), "Ultra 9", ("ultra 9", "u9", "core ultra 9")),
    (re.compile(r"\b(?:core\s*)?ultra\s*7\b|\bu7\b"), "Ultra 7", ("ultra 7", "u7", "core ultra 7")),
    (re.compile(r"\b(?:core\s*)?ultra\s*5\b|\bu5\b"), "Ultra 5", ("ultra 5", "u5", "core ultra 5")),
    (re.compile(r"\b(?:core\s*)?i9\b"), "Core i9", ("i9", "core i9")),
    (re.compile(r"\b(?:core\s*)?i7\b"), "Core i7", ("i7", "core i7")),
    (re.compile(r"\b(?:core\s*)?i5\b"), "Core i5", ("i5", "core i5")),
    (re.compile(r"\b(?:core\s*)?i3\b"), "Core i3", ("i3", "core i3")),
    (re.compile(r"\b(?:ryzen\s*9|r9)\b"), "Ryzen 9", ("ryzen 9", "r9")),
    (re.compile(r"\b(?:ryzen\s*7|r7)\b"), "Ryzen 7", ("ryzen 7", "r7")),
    (re.compile(r"\b(?:ryzen\s*5|r5)\b"), "Ryzen 5", ("ryzen 5", "r5")),
    (re.compile(r"\b(?:w11|win\s*11|windows\s*11)\b"), "Windows 11", ("w11", "win11", "win 11", "windows 11")),
    (re.compile(r"\b(?:w10|win\s*10|windows\s*10)\b"), "Windows 10", ("w10", "win10", "win 10", "windows 10")),
]

GPU_RE = re.compile(r"\b((?:rtx|gtx|rx)\s*\d{3,4}(?:\s*(?:ti|super|xt|m))?)\b")
APPLE_CHIP_RE = re.compile(r"\b(m[1-9](?:\s*(?:pro|max|ultra))?)\b")
CAPACITY_RE = re.compile(r"\b(\d+(?:gb|tb))\b")
OS_TOKEN_RE = re.compile(r"\b(?:w10|w11|win10|win11|windows)\b")
CPU_SHORT_RE = re.compile(r"\b(?:u[579]|i[3579]|r[3579]|ultra)\b")


def normalize_text(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    s = re.sub(r"(\d+)\s+(gb|tb)\b", r"\1\2", s)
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

    for pat, label, aliases in SPEC_SYNONYMS:
        if pat.search(norm):
            add_spec(label, aliases)

    for m in GPU_RE.finditer(norm):
        gpu = " ".join(m.group(1).split())
        compact = gpu.replace(" ", "")
        add_spec(gpu.upper(), (gpu, compact))

    for m in APPLE_CHIP_RE.finditer(norm):
        chip = " ".join(m.group(1).split())
        add_spec(chip.upper(), (chip,))

    for m in CAPACITY_RE.finditer(norm):
        cap = m.group(1)
        aliases: list[str] = [cap, re.sub(r"(\d+)(gb|tb)", r"\1 \2", cap)]
        if cap == "1tb":
            aliases.extend(["1000gb", "1024gb"])
        elif cap == "2tb":
            aliases.extend(["2000gb"])
        add_spec(cap.upper(), tuple(dict.fromkeys(aliases)))

    tokens = norm.split()
    detected = detect_category(raw)
    target_category = category if (category and category != "all") else detected
    allow_accessories = (
        target_category in ("accesorio", "auriculares", "monitor", "motherboard", "gpu")
        or (any(t in ACCESSORY_WORDS for t in tokens) and target_category not in ("laptop", "celular"))
    )

    stripped: list[str] = []
    for tok in tokens:
        if tok in FILLER_WORDS:
            continue
        if CAPACITY_RE.fullmatch(tok) or OS_TOKEN_RE.fullmatch(tok) or CPU_SHORT_RE.fullmatch(tok):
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
        core_list = no_gpu[:4] if len(no_gpu) >= 2 else model_tokens[:4]
    elif stripped:
        core_list = stripped[:4]
    else:
        core_list = tokens[:4]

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
        target_category=target_category,
    )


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
    if parsed.target_category in ("laptop", "celular"):
        if item_specs.category in {"auriculares", "monitor", "motherboard", "gpu", "accesorio"}:
            return None
        if item_specs.category != parsed.target_category and item_specs.category != "producto":
            return None
    elif parsed.target_category in ("monitor", "auriculares", "accesorio", "motherboard", "gpu"):
        if item_specs.category != parsed.target_category:
            return None
    elif parsed.target_category == "componentes" and item_specs.category not in ("motherboard", "gpu"):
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
        score = round((core_ratio * 55.0) + (fuzzy_ratio * 15.0) + (spec_ratio * 30.0), 1)
    else:
        score = round((core_ratio * 75.0) + (fuzzy_ratio * 25.0), 1)

    if core_ratio < 0.34 and fuzzy_ratio < 0.55:
        return None

    # Exigir código alfanumérico de modelo (ej. g16, xm5) para considerar similar/exacta
    model_codes = [t for t in parsed.core_tokens if any(ch.isdigit() for ch in t)]
    has_model_code = all(_contains_alias(title_norm, mc) for mc in model_codes)

    if core_ratio >= 0.99 and (not parsed.specs or (spec_ratio >= 0.8 and len(missing_specs) <= 1)):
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
    """Filtra y ordena productos por relevancia (tier -> score -> menor precio)."""
    tier_rank = {"exact": 0, "similar": 1, "related": 2}
    ranked: list[MatchedItem] = []
    for it in items:
        m = score_item(it, parsed)
        if m is not None:
            ranked.append(m)
    ranked.sort(key=lambda m: (tier_rank[m.match_tier], -m.score, m.item.price))
    return ranked

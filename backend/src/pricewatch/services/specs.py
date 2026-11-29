"""Extracción y organización de características técnicas desde texto crudo de tiendas."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import unicodedata
from dataclasses import asdict, dataclass

from ..core.cache import CacheBackend

log = logging.getLogger(__name__)

NON_LAPTOP_CATEGORY_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("auriculares", re.compile(r"\b(?:auricular(?:es)?|audifono(?:s)?|headset|earbuds?)\b")),
    ("monitor", re.compile(r"\b(?:monitor(?:es)?|pantalla\s+gamer)\b")),
    ("motherboard", re.compile(r"\b(?:motherboard|placa\s+madre|mainboard)\b")),
    ("gpu", re.compile(r"\b(?:tarjeta\s+de\s+video|tarjeta\s+grafica)\b")),
    ("accesorio", re.compile(
        r"\b(?:mochila|funda|maletin|cargador|cable|adaptador|soporte|cooler|estuche|"
        r"protector|mica|teclado|mouse|parlante|silla|escritorio|alfombrilla|mousepad)\b"
    )),
]

CPU_PATTERNS = [
    re.compile(r"(intel\s+core\s+ultra\s+[579](?:\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(core\s+ultra\s+[579](?:\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(amd\s+ryzen\s+[3579](?:\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(ryzen\s+[3579](?:\s*-\s*\w+|\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(intel\s+core\s+i[3579](?:\s*-\s*\w+|\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(core\s+i[3579](?:\s*-\s*\w+|\s+\w+)?)", re.IGNORECASE),
    re.compile(r"(chip\s+m[1-9](?:\s+(?:pro|max|ultra))?)", re.IGNORECASE),
    re.compile(r"\b(m[1-9](?:\s+(?:pro|max|ultra))?)\b", re.IGNORECASE),
]

GPU_PATTERN = re.compile(r"\b((?:nvidia\s+geforce\s+)?(?:rtx|gtx|rx)\s*\d{3,4}(?:\s*(?:ti|super|xt|m))?(?:\s+\d+\s*gb)?)", re.IGNORECASE)
RAM_PATTERN = re.compile(
    r"\b(\d{1,3}\s*gb)\s*(?:de\s*)?(?:ram|ddr[45])\b|"
    r"\b(?:memoria\s+ram|ram)\s*:?\s*(\d{1,3}\s*gb)\b",
    re.IGNORECASE,
)
STORAGE_PATTERN = re.compile(
    r"\b(\d+(?:\.\d+)?\s*(?:tb|gb))\s*(?:ssd|hdd|nvme|m\.2)\b|"
    r"\b(?:capacidad\s+del\s+disco\s+duro|ssd|hdd|nvme)\s*:?\s*(\d+(?:\.\d+)?\s*(?:tb|gb))\b",
    re.IGNORECASE,
)
SCREEN_PATTERN = re.compile(
    r"\b(1[1-8](?:\.\d)?\s*(?:\"|pulgadas?|''|fhd|wuxga|2\.5k|qhd|oled)?(?:\s+\d{2,3}\s*hz)?)",
    re.IGNORECASE,
)
OS_PATTERN = re.compile(
    r"\b(windows\s+1[01](?:\s+(?:home|pro))?|w1[01]|macos|freedos|linux)\b",
    re.IGNORECASE,
)


def _ascii_lower(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()


@dataclass(frozen=True)
class ProductSpecs:
    category: str = "producto"
    cpu: str | None = None
    gpu: str | None = None
    ram: str | None = None
    storage: str | None = None
    screen: str | None = None
    os: str | None = None
    organized_by: str = "rules"

    def to_dict(self) -> dict:
        return asdict(self)


def detect_category(title: str) -> str:
    low = _ascii_lower(title)
    for cat, pat in NON_LAPTOP_CATEGORY_PATTERNS:
        head = low.split("+")[0]
        if pat.search(head):
            return cat
    if re.search(r"\b(?:laptop|notebook|ultrabook|macbook|chromebook|portatil)\b", low):
        return "laptop"
    if re.search(r"\b(?:iphone|samsung\s+galaxy|xiaomi|redmi|motorola|celular|smartphone)\b", low):
        return "celular"
    return "producto"


def extract_specs_fast(title: str, raw_specs: str | None = None) -> ProductSpecs:
    """Extrae especificaciones técnicas clave desde el título y la ficha de la tienda."""
    cat = detect_category(title)
    source = f"{title} | {raw_specs}" if raw_specs else title

    cpu = None
    for pat in CPU_PATTERNS:
        m = pat.search(source)
        if m:
            cpu = " ".join(m.group(1).split())
            break

    gpu = None
    mg = GPU_PATTERN.search(source)
    if mg:
        gpu = " ".join(mg.group(1).split())

    ram = None
    mr = RAM_PATTERN.search(source)
    if mr:
        ram = " ".join((mr.group(1) or mr.group(2)).split()).upper()
    else:
        for m in re.finditer(r"\b(8|12|16|24|32|64)\s*gb\b", source, re.IGNORECASE):
            val = f"{m.group(1)}GB"
            if not gpu or val.lower() not in gpu.lower().replace(" ", ""):
                ram = val
                break

    storage = None
    ms = STORAGE_PATTERN.search(source)
    if ms:
        storage = " ".join((ms.group(1) or ms.group(2)).split()).upper()
    else:
        mt = re.search(r"\b(256\s*gb|512\s*gb|[124]\s*tb)\b", source, re.IGNORECASE)
        if mt:
            storage = " ".join(mt.group(1).split()).upper()

    screen = None
    msc = SCREEN_PATTERN.search(source)
    if msc:
        candidate = " ".join(msc.group(1).split())
        if any(k in candidate.lower() for k in ('"', "pulg", "hz", "fhd", "wuxga", "qhd", "2.5k", "oled")) or "." in candidate:
            screen = candidate

    os_name = None
    mos = OS_PATTERN.search(source)
    if mos:
        raw_os = " ".join(mos.group(1).split())
        os_name = "Windows 11" if raw_os.lower() == "w11" else ("Windows 10" if raw_os.lower() == "w10" else raw_os)

    return ProductSpecs(
        category=cat,
        cpu=cpu,
        gpu=gpu,
        ram=ram,
        storage=storage,
        screen=screen,
        os=os_name,
        organized_by="rules",
    )


AI_SYSTEM = (
    "Eres un organizador de fichas técnicas de tecnología. "
    "Recibes una lista JSON con productos (id, title, raw_specs) extraídos de tiendas online. "
    "Devuelve ÚNICAMENTE un JSON válido con una lista de objetos, uno por cada id, con este formato exacto: "
    '[{"id": "...", "category": "laptop|celular|monitor|motherboard|auriculares|accesorio|otro", '
    '"cpu": "...|null", "gpu": "...|null", "ram": "...|null", "storage": "...|null", '
    '"screen": "...|null", "os": "...|null"}]. '
    "REGLAS: usa únicamente datos presentes en title y raw_specs; no inventes especificaciones; usa null si no aparece."
)


def _call_gemini_specs(pending: list[dict], model: str) -> str:
    from google import genai

    client = genai.Client()
    interaction = client.interactions.create(
        model=model,
        system_instruction=AI_SYSTEM,
        input=json.dumps(pending, ensure_ascii=False),
        store=False,
    )
    return (interaction.output_text or "").strip()


async def organize_specs_ai(
    items: list[dict],
    model: str,
    cache: CacheBackend,
) -> dict[str, dict]:
    """Usa Gemini para organizar características técnicas desde la página de la tienda (con caché)."""
    if not items or not os.getenv("GEMINI_API_KEY"):
        return {}

    organized: dict[str, dict] = {}
    pending: list[dict] = []

    for it in items[:15]:
        url = it["url"]
        cached = await cache.get_json(f"specs:ai:{url}")
        if cached is not None:
            organized[url] = cached
        else:
            pending.append({
                "id": url,
                "title": it["name"],
                "raw_specs": it.get("raw_specs") or "",
            })

    if not pending:
        return organized

    try:
        raw_text = await asyncio.to_thread(_call_gemini_specs, pending, model)
        m = re.search(r"\[.*\]", raw_text, re.DOTALL)
        if not m:
            return organized
        parsed_list = json.loads(m.group(0))
        for entry in parsed_list:
            url = entry.get("id")
            if not url:
                continue
            spec_dict = {
                "category": entry.get("category") or "producto",
                "cpu": entry.get("cpu"),
                "gpu": entry.get("gpu"),
                "ram": entry.get("ram"),
                "storage": entry.get("storage"),
                "screen": entry.get("screen"),
                "os": entry.get("os"),
                "organized_by": "ai",
            }
            organized[url] = spec_dict
            await cache.set_json(f"specs:ai:{url}", spec_dict, ttl_sec=86400)
    except Exception as exc:  # noqa: BLE001
        log.warning("No se pudo organizar specs con Gemini (se mantienen reglas locales): %s", exc)

    return organized

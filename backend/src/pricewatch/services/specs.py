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
        r"protector|mica|teclado|mouse|parlante|silla|escritorio|alfombrilla|mousepad|"
        r"correa|botella\s+de\s+tinta|tinta\s+refill|cartucho|toner|control\s+remoto|"
        r"fuente\s+de\s+poder|refrigeracion\s+liquida)\b"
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
    re.compile(r"\b((?:mediatek\s+)?dimensity\s+\d+\+?)", re.IGNORECASE),
    re.compile(r"\b((?:qualcomm\s+)?snapdragon\s+[a-z0-9]+(?:\s+gen\s*\d+)?)", re.IGNORECASE),
    re.compile(r"\b(mediatek\s+helio\s+[a-z]\d+|exynos\s+\d+)\b", re.IGNORECASE),
]

GPU_PATTERN = re.compile(r"\b((?:nvidia\s+geforce\s+)?(?:rtx|gtx|rx)\s*\d{3,4}(?:\s*(?:ti|super|xt|m))?(?:\s+\d+\s*gb)?)", re.IGNORECASE)
RAM_PATTERN = re.compile(
    r"\b(\d{1,3}\s*gb)\s*(?:de\s*)?(?:ram|ddr[45])\b|"
    r"\b(?:memoria\s+ram|ram)\s*:?\s*(\d{1,3}\s*gb)\b",
    re.IGNORECASE,
)
STORAGE_PATTERN = re.compile(
    r"\b(\d+(?:\.\d+)?\s*(?:tb|gb))\s*(?:de\s*)?(?:ssd|hdd|nvme|m\.2|memoria\s+interna|almacenamiento|rom)\b|"
    r"\b(?:capacidad\s+del\s+disco\s+duro|memoria\s+interna|almacenamiento|ssd|hdd|nvme)\s*:?\s*(\d+(?:\.\d+)?\s*(?:tb|gb))\b",
    re.IGNORECASE,
)
SCREEN_PATTERN = re.compile(
    r"\b(1[0-8](?:\.\d)?\s*(?:\"|pulgadas?|''|fhd|wuxga|2\.5k|qhd|oled)?(?:\s+\d{2,3}\s*hz)?)",
    re.IGNORECASE,
)
OS_PATTERN = re.compile(
    r"\b(windows\s+1[01](?:\s+(?:home|pro))?|w1[01]|macos|freedos|linux|"
    r"android\s*\d{1,2}|ipados\s*\d{0,2}|ios\s+\d{1,2}|harmonyos)\b",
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
    canonical_model: str | None = None
    attributes: dict[str, str] | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def detect_category(title: str) -> str:
    low = _ascii_lower(title)
    head = low.split("+")[0]
    for cat, pat in NON_LAPTOP_CATEGORY_PATTERNS:
        if pat.search(head):
            return cat
    if re.search(r"\b(?:consola\s+portatil|nintendo\s+switch|playstation|xbox\s+(?:series|one))\b", head):
        return "consola"
    if re.search(r"\b(?:smartwatch|reloj\s+inteligente|redmi\s+watch|apple\s+watch|galaxy\s+watch)\b", head):
        return "smartwatch"
    if re.search(r"\b(?:aire\s+acondicionado|climatizador)\b", head):
        return "aire_acondicionado"
    if re.search(r"\b(?:refrigeradora?|frigobar|congelador)\b", head):
        return "refrigeradora"
    if re.search(r"\b(?:lavadora|lavaseca|secadora)\b", head):
        return "lavadora"
    if re.search(r"\b(?:impresora|multifuncional|ecotank)\b", head):
        return "impresora"
    if re.search(r"\b(?:televisor|smart\s*tv)\b", head):
        return "televisor"
    if re.search(r"\b(?:laptop|notebook|ultrabook|macbook|chromebook|portatil)\b", low):
        return "laptop"
    if re.search(r"\b(?:tablet|tablets|ipad|galaxy\s+tab)\b", low):
        return "tablet"
    if re.search(r"\b(?:iphone|samsung\s+galaxy|xiaomi|redmi|motorola|celular|smartphone)\b", low):
        return "celular"
    return "producto"


RETAIL_DEPARTMENT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("electrohogar", re.compile(
        r"\b(?:refrigeradora|nevera|congeladora|lavadora|secadora|cocina|horno|microondas|"
        r"licuadora|batidora|freidora|air\s*fryer|olla\s+arrocera|hervidor|cafetera|"
        r"aspiradora|terma|ventilador|aire\s+acondicionado|plancha|extracto(?:r|ra))\b"
    )),
    ("tv_gaming", re.compile(
        r"\b(?:televisor(?:es)?|smart\s+tv|oled\s+tv|qled|nanocell|playstation|ps[45]|"
        r"nintendo\s+switch|xbox|consola|joystick|mando\s+gamer|silla\s+gamer|soundbar)\b"
    )),
    ("oficina", re.compile(
        r"\b(?:cuaderno|anillado|libreta|folder|archivador|lapicero|pluma|resaltador|"
        r"hoja\s+bond|papel\s+bond|pizarra|calculadora|tinta|toner|cartucho|mochila\s+escolar)\b"
    )),
    ("supermercado", re.compile(
        r"\b(?:arroz|azucar|aceite|leche|fideos|atun|cafe|te\s+verde|gaseosa|agua\s+mineral|"
        r"detergente|suavizante|lejia|papel\s+higienico|shampoo|jabon|pañal|cereal|galleta)\b"
    )),
    ("moda_deportes", re.compile(
        r"\b(?:zapatilla|zapato|bota|sandalia|polera|casaca|pantalon|jean|polo|camisa|"
        r"vestido|perfume|colonia|bicicleta|trotadora|mancuerna|pelota|balon)\b"
    )),
    ("hogar", re.compile(
        r"\b(?:escritorio|silla\s+de\s+oficina|sillon|sofa|colchon|cama|ropero|estante|"
        r"mesa|taladro|amoladora|llave|destornillador|herramienta|lampara|foco|luminaria|camara\s+de\s+seguridad)\b"
    )),
    ("celulares", re.compile(
        r"\b(?:celular|smartphone|iphone|poco\s+[a-z0-9]+|redmi\s+note|galaxy\s+[amsz]\d+|"
        r"smartwatch|reloj\s+inteligente|audifono|auricular|earbuds|airpods|headset|parlante\s+bluetooth|cargador\s+portatil)\b"
    )),
    ("tecnologia", re.compile(
        r"\b(?:laptop|notebook|ultrabook|macbook|chromebook|tablet|ipad|monitor|impresora|"
        r"escaner|router|ssd|nvme|memoria\s+ram|ddr[45]|procesador|ryzen|core\s+i[3579]|core\s+ultra|"
        r"tarjeta\s+de\s+video|rtx\s*\d+|motherboard|placa\s+madre|teclado|mouse|webcam|hub\s+usb|oled|qhd)\b"
    )),
]


RETAIL_DEPARTMENT_LABELS: dict[str, str] = {
    "tecnologia": "Tecnología y Cómputo",
    "celulares": "Celulares y Audio",
    "tv_gaming": "TV y Gaming",
    "electrohogar": "Electrohogar",
    "hogar": "Hogar y Ferretería",
    "oficina": "Oficina y Útiles",
    "supermercado": "Supermercado",
    "moda_deportes": "Moda y Deportes",
}
RETAIL_DEPARTMENTS: set[str] = set(RETAIL_DEPARTMENT_LABELS)


def detect_department(text: str) -> str:
    """Clasifica un producto en un departamento de retail o 'otros'."""
    low = _ascii_lower(text)
    for dept, pat in RETAIL_DEPARTMENT_PATTERNS:
        if pat.search(low):
            return dept
    return "otros"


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

    attributes: dict[str, str] = {}
    if raw_specs:
        vtex_key_map = {
            "marca": "Marca",
            "modelo": "Modelo",
            "tipo de producto": "Tipo de producto",
            "tecnologia tv": "Tecnología TV",
            "tecnologia de imagen": "Tecnología de imagen",
            "resolucion de imagen": "Resolución",
            "resolucion de pantalla": "Resolución",
            "definicion": "Definición",
            "funcionalidad": "Funcionalidad",
            "sistema operativo": "Sistema operativo",
            "procesador": "Procesador",
            "velocidad del procesador": "Velocidad CPU",
            "generacion procesador": "Generación CPU",
            "nucleos del procesador": "Núcleos CPU",
            "memoria ram": "Memoria RAM",
            "memoria interna": "Almacenamiento",
            "capacidad de almacenamiento": "Almacenamiento",
            "tipo de disco duro": "Tipo de almacenamiento",
            "tamano de pantalla": "Pantalla",
            "tamano de la pantalla computo": "Pantalla",
            "pulgadas": "Pulgadas",
            "diseno tv": "Diseño",
            "diseno de pantalla": "Diseño de pantalla",
            "potencia de parlantes": "Potencia de sonido",
            "potencia": "Potencia",
            "potencia nominal (w)": "Potencia",
            "voltaje de operacion": "Voltaje",
            "capacidad": "Capacidad",
            "capacidad (kilogramos)": "Capacidad",
            "capacidad (kg)": "Capacidad",
            "capacidad de lavado (kg)": "Capacidad",
            "tipo de carga": "Tipo de carga",
            "eficiencia energetica": "Eficiencia energética",
            "numero de programas": "Programas",
            "programas": "Programas",
            "centrifugado": "Centrifugado",
            "tecnologia": "Tecnología",
            "material del tambor": "Material del tambor",
            "numero de entradas hdmi": "Entradas HDMI",
            "numero de entradas usb": "Entradas USB",
            "puerto ethernet": "Puerto Ethernet",
            "conexion wi fi": "Wi-Fi",
            "wi-fi": "Wi-Fi",
            "conexion bluetooth": "Bluetooth",
            "bluetooth": "Bluetooth",
            "sintonizador digital": "Sintonizador digital",
            "camara trasera": "Cámara trasera",
            "camara principal": "Cámara principal",
            "camara frontal": "Cámara frontal",
            "camara frontal (mp)": "Cámara frontal",
            "camara ultra gran angular": "Cámara ultra gran angular",
            "conectividad": "Conectividad",
            "memoria expandible": "Memoria expandible",
            "lector tarjeta sd": "Lector tarjeta SD",
            "lector tarjeta sim": "Lector tarjeta SIM",
            "tipo de pantalla": "Tipo de pantalla",
            "entrada de audio": "Entrada de audio",
            "garantia": "Garantía",
            "requiere instalacion": "Requiere instalación",
            "bateria": "Batería",
            "duracion de bateria": "Duración de batería",
            "material": "Material",
            "material principal": "Material",
            "dimensiones": "Dimensiones",
            "numero de cajones": "Cajones",
            "color": "Color",
            "color principal": "Color",
            "color / acabado exterior": "Color",
            "caracteristicas principales": "Características principales",
            "caracteristicas": "Características",
        }
        skip_raw_keys = {
            "rango pantalla computo",
            "rango pulgadas",
            "rango pantalla celulares",
            "observaciones adicionales",
            "incluye",
        }
        for segment in raw_specs.split("|"):
            if ":" not in segment:
                continue
            k_raw, _, v_raw = segment.partition(":")
            k_clean = " ".join(k_raw.split()).strip()
            k_norm = _ascii_lower(k_clean)
            v_clean = " ".join(v_raw.split()).strip()
            # Descartar párrafos largos de descripción comercial que contienen ':'
            if len(k_clean) > 45 or len(k_clean.split()) > 6 or "." in k_clean:
                continue
            if not k_clean or not v_clean or k_norm in skip_raw_keys or v_clean.lower() in {"n/a", "-"}:
                continue
            canonical = vtex_key_map.get(k_norm) or k_clean
            if canonical not in attributes and len(attributes) < 24:
                attributes[canonical] = v_clean[:120]

    if cpu and "Procesador" not in attributes:
        attributes["Procesador"] = cpu
    if ram and "Memoria RAM" not in attributes:
        attributes["Memoria RAM"] = ram
    if storage and "Almacenamiento" not in attributes:
        attributes["Almacenamiento"] = storage
    if screen and "Pantalla" not in attributes:
        attributes["Pantalla"] = screen
    if os_name and "Sistema operativo" not in attributes:
        attributes["Sistema operativo"] = os_name
    mbat = re.search(r"\b(\d{4,5}\s*mah)\b", source, re.IGNORECASE)
    if mbat and "Batería" not in attributes:
        attributes["Batería"] = " ".join(mbat.group(1).split())
    mcam_rear = re.search(
        r"\bc[aá]mara\s+(?:trasera|principal)\s*(?:de)?\s*:?\s*(\d{1,3}\s*mp)\b",
        source,
        re.IGNORECASE,
    )
    if mcam_rear and "Cámara trasera" not in attributes and "Cámara principal" not in attributes:
        attributes["Cámara trasera"] = mcam_rear.group(1).upper()
    mcam_front = re.search(
        r"\bc[aá]mara\s+frontal\s*(?:de)?\s*:?\s*(\d{1,3}\s*mp)\b",
        source,
        re.IGNORECASE,
    )
    if mcam_front and "Cámara frontal" not in attributes:
        attributes["Cámara frontal"] = mcam_front.group(1).upper()
    mhz = re.search(r"\b(\d{2,3}\s*hz)\b", source, re.IGNORECASE)
    if mhz and "Frecuencia" not in attributes:
        attributes["Frecuencia"] = mhz.group(1).upper()
    mpanel = re.search(r"\b(ips|oled|qled|va|tn|amoled|mini\s*led)\b", source, re.IGNORECASE)
    if mpanel and "Panel" not in attributes and "Tecnología TV" not in attributes:
        attributes["Panel"] = mpanel.group(1).upper()
    mcap = re.search(r"\b(\d+(?:[.,]\d+)?\s*(?:kg|litros?|lt|l|ml|w|watts|btu|hojas|pulgs?))\b", source, re.IGNORECASE)
    if mcap and "Capacidad" not in attributes and "Potencia" not in attributes and "Potencia de sonido" not in attributes:
        attributes["Capacidad / Potencia"] = " ".join(mcap.group(1).split())
    mcolor = re.search(
        r"\b(negro|blanco|gris|plateado|silver|black|white|azul|rojo|verde|dorado|titanium)\b",
        source,
        re.IGNORECASE,
    )
    if mcolor and "Color" not in attributes:
        attributes["Color"] = mcolor.group(1).capitalize()

    if not os_name and attributes.get("Sistema operativo"):
        os_name = attributes["Sistema operativo"]

    return ProductSpecs(
        category=cat,
        cpu=cpu,
        gpu=gpu,
        ram=ram,
        storage=storage,
        screen=screen,
        os=os_name,
        organized_by="rules",
        attributes=attributes or None,
    )


AI_SYSTEM = (
    "Eres un organizador estricto de fichas técnicas para un comparador retail multi-categoría. "
    "Recibes una lista JSON con productos (id, title, raw_specs) extraídos de tiendas online. "
    "Devuelve ÚNICAMENTE un JSON válido con una lista de objetos, uno por cada id, con este formato exacto: "
    '[{"id": "...", "category": "ej. laptop|tablet|celular|monitor|televisor|lavadora|refrigeradora|audifonos|impresora|cuaderno|accesorio|...", '
    '"canonical_model": "marca + modelo + variante/capacidad/color clave en minúsculas para unificar entre tiendas", '
    '"cpu": "...|null", "gpu": "...|null", "ram": "...|null", "storage": "...|null", '
    '"screen": "...|null", "os": "...|null", '
    '"attributes": {"Característica 1": "valor", "Característica 2": "valor"}}]. '
    "REGLAS ESTRICTAS: "
    "1) SOLO organiza, limpia y normaliza los datos que aparecen LITERALMENTE en 'title' y 'raw_specs'. "
    "2) En 'canonical_model' deja solo marca, modelo y capacidad/color clave sin frases comerciales ni tienda (ej. 'xiaomi redmi watch 5 active negro', 'samsung galaxy tab s10 fe 128gb 8gb gris'). "
    "3) PROHIBIDO usar conocimiento previo del modelo o inventar/completar especificaciones que no estén escritas en 'title' o 'raw_specs'. "
    "4) En 'attributes' conserva todas las especificaciones útiles que sí figuren en 'title' y 'raw_specs', sin recortarlas ni poner 'No especificado'. "
    "5) Para cpu/gpu/ram/storage/screen/os usa null si no aparece literalmente en el texto."
)


def _norm_grounding(text: str) -> str:
    s = _ascii_lower(text)
    s = re.sub(r"(\d+)\s+(gb|tb|mb|mp|hz|kg|w|mah|pulgadas?)\b", r"\1\2", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _is_grounded_in_source(value: str | None, source_norm: str, source_compact: str) -> bool:
    """Verifica que un valor devuelto por Gemini exista realmente en el texto de la tienda."""
    if not value:
        return False
    val_norm = _norm_grounding(value)
    if not val_norm:
        return False
    if val_norm in source_norm or val_norm.replace(" ", "") in source_compact:
        return True
    tokens = [t for t in val_norm.split() if len(t) >= 2]
    if not tokens:
        return val_norm in source_norm.split()
    hits = sum(1 for t in tokens if t in source_norm or t in source_compact)
    return hits == len(tokens)


def _grounded_field(val: object, src_text: str, src_norm: str, src_compact: str) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() == "null":
        return None
    if src_text and not _is_grounded_in_source(s, src_norm, src_compact):
        return None
    return s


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

    for it in items[:30]:
        url = it["url"]
        cached = await cache.get_json(f"specs:ai:v6:{url}")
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

    by_url = {it["url"]: it for it in items}
    batches = [pending[i : i + 15] for i in range(0, len(pending), 15)]
    try:
        raw_texts = await asyncio.gather(
            *(asyncio.to_thread(_call_gemini_specs, batch, model) for batch in batches),
            return_exceptions=True,
        )
        parsed_list: list[dict] = []
        for raw_text in raw_texts:
            if isinstance(raw_text, BaseException) or not isinstance(raw_text, str):
                continue
            m = re.search(r"\[.*\]", raw_text, re.DOTALL)
            if m:
                parsed_list.extend(json.loads(m.group(0)))
        if not parsed_list:
            return organized
        for entry in parsed_list:
            url = entry.get("id")
            if not url:
                continue
            src_item = by_url.get(url)
            src_text = f"{src_item['name']} {src_item.get('raw_specs') or ''}" if src_item else ""
            src_norm = _norm_grounding(src_text)
            src_compact = src_norm.replace(" ", "")

            raw_attrs = entry.get("attributes")
            clean_attrs: dict[str, str] = {}
            if isinstance(raw_attrs, dict):
                for k, v in raw_attrs.items():
                    if not k or v is None:
                        continue
                    v_str = str(v).strip()
                    if not v_str or v_str.lower() == "null":
                        continue
                    if not src_text or _is_grounded_in_source(v_str, src_norm, src_compact):
                        clean_attrs[str(k).strip()] = v_str

            # Completar con atributos extraídos directamente de la tienda si Gemini omitió alguno
            if src_item:
                fast_attrs = extract_specs_fast(src_item["name"], src_item.get("raw_specs")).attributes or {}
                existing_low = {_ascii_lower(k) for k in clean_attrs}
                for fk, fv in fast_attrs.items():
                    if _ascii_lower(fk) not in existing_low and len(clean_attrs) < 24:
                        clean_attrs[fk] = fv
                        existing_low.add(_ascii_lower(fk))

            spec_dict = {
                "category": entry.get("category") or "producto",
                "canonical_model": _grounded_field(entry.get("canonical_model"), src_text, src_norm, src_compact),
                "cpu": _grounded_field(entry.get("cpu"), src_text, src_norm, src_compact),
                "gpu": _grounded_field(entry.get("gpu"), src_text, src_norm, src_compact),
                "ram": _grounded_field(entry.get("ram"), src_text, src_norm, src_compact),
                "storage": _grounded_field(entry.get("storage"), src_text, src_norm, src_compact),
                "screen": _grounded_field(entry.get("screen"), src_text, src_norm, src_compact),
                "os": _grounded_field(entry.get("os"), src_text, src_norm, src_compact),
                "organized_by": "ai",
                "attributes": clean_attrs or None,
            }
            organized[url] = spec_dict
            await cache.set_json(f"specs:ai:v6:{url}", spec_dict, ttl_sec=86400)
    except Exception as exc:  # noqa: BLE001
        log.warning("No se pudo organizar specs con Gemini (se mantienen reglas locales): %s", exc)

    return organized


async def verify_gemini_startup(model: str) -> tuple[bool, str]:
    """Verifica al iniciar el backend si GEMINI_API_KEY está configurada y responde."""
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        return False, "sin GEMINI_API_KEY (usando extractor de reglas)"
    try:
        raw = await asyncio.wait_for(
            asyncio.to_thread(
                lambda: _call_gemini_ping(model),
            ),
            timeout=8.0,
        )
        if raw:
            return True, f"activo ({model})"
        return False, f"respuesta vacía ({model})"
    except Exception as exc:  # noqa: BLE001
        return False, f"error ({type(exc).__name__})"


def _call_gemini_ping(model: str) -> str:
    from google import genai

    client = genai.Client()
    interaction = client.interactions.create(
        model=model,
        input="Responde solo OK",
        store=False,
    )
    return (interaction.output_text or "").strip()

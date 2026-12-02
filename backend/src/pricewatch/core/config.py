from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

import yaml

BACKEND_ROOT = Path(__file__).resolve().parents[3]


@dataclass
class StoreCfg:
    name: str
    start_url: str
    currency: str = "USD"
    max_pages: int = 3
    selectors: dict = field(default_factory=dict)
    enabled: bool = True
    type: str = "css"          # css | next_falabella | next_ripley | vtex_api
    min_price: float = 0.0     # descarta accesorios baratos que se cuelan en la búsqueda
    api_query: str = "laptop"  # solo vtex_api: texto de búsqueda
    category_regex: str | None = None  # solo vtex_api: la categoría final debe cumplirla
    search_url: str | None = None      # plantilla para búsqueda en vivo ({query})
    sales_channel: str = "1"           # política comercial (sc=) permitida en VTEX


@dataclass
class Settings:
    db_path: str
    drop_threshold: float
    window_days: int
    request_delay: float
    model: str
    database_url: str | None = None
    redis_url: str | None = None
    search_timeout: float = 6.0
    cache_ttl_sec: int = 1200
    cors_origins: tuple[str, ...] = ("*",)
    admin_token: str | None = None
    serper_api_key: str | None = None


def load_dotenv_if_present() -> None:
    """Carga variables de .env en la raíz del proyecto si aún no están en os.environ."""
    for candidate in (BACKEND_ROOT.parent / ".env", BACKEND_ROOT / ".env"):
        if not candidate.exists():
            continue
        for raw in candidate.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, _, v = line.partition("=")
            key = k.strip()
            if key and key not in os.environ:
                os.environ[key] = v.strip().strip('"').strip("'")
        break


def get_settings() -> Settings:
    load_dotenv_if_present()
    raw_origins = os.getenv("CORS_ORIGINS", "*")
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip()) or ("*",)
    return Settings(
        db_path=os.getenv("DB_PATH", "data/pricewatch.db"),
        drop_threshold=float(os.getenv("DROP_THRESHOLD_PCT", "5")),
        window_days=int(os.getenv("WINDOW_DAYS", "30")),
        request_delay=float(os.getenv("REQUEST_DELAY_SEC", "2")),
        model=os.getenv("GEMINI_MODEL", "gemini-4-hydrogen"),
        database_url=os.getenv("DATABASE_URL") or None,
        redis_url=os.getenv("REDIS_URL") or None,
        search_timeout=float(os.getenv("SEARCH_TIMEOUT_SEC", "6.0")),
        cache_ttl_sec=int(os.getenv("CACHE_TTL_SEC", "1200")),
        cors_origins=origins,
        admin_token=os.getenv("ADMIN_TOKEN") or None,
        serper_api_key=os.getenv("SERPER_API_KEY") or None,
    )


def resolve_backend_path(rel_or_abs: str) -> Path:
    p = Path(rel_or_abs)
    if p.exists():
        return p
    candidate = BACKEND_ROOT / rel_or_abs
    return candidate if candidate.exists() else p


def load_stores(path: str = "config/stores.yaml") -> list[StoreCfg]:
    target = resolve_backend_path(path)
    data = yaml.safe_load(target.read_text(encoding="utf-8"))
    return [StoreCfg(**s) for s in data["stores"] if s.get("enabled", True)]

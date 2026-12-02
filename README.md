# PriceWatch PE

Plataforma web full-stack para monitoreo de precios en Perú, búsqueda paralela en tiempo real mediante **Server-Sent Events (SSE)**, emparejamiento ponderado de productos, extracción de fichas técnicas verificada con **IA (Gemini 3.5 Flash-Lite)** y asistente analista con *Generative UI*.

## Tiendas soportadas ([stores.yaml](backend/config/stores.yaml))

- **Búsqueda en vivo (6 tiendas VTEX activas):** PlazaVea (`sc=1`), Oechsle (`sc=1`), Promart (`sc=2`), Coolbox (`sc=1`), Metro (`sc=1`) y Wong (`sc=70`).
- **Monitoreo diario de catálogo:** incluye también **Ripley** (excluida de búsqueda libre en vivo para respetar `robots.txt` sobre `/search/`).
- **Deshabilitadas por defecto:** Falabella y Sodimac (protección Cloudflare HTTP 403) y Shopstar.

## Características principales

- **Streaming SSE (`/api/search/stream`):** consultas asíncronas en paralelo con `httpx` + `asyncio` y entrega progresiva por tienda apenas responde la primera.
- **Emparejamiento ponderado (`matcher.py`):** normalización de consultas, filtros de categoría y accesorios, similitud difusa con **RapidFuzz** (`token_set_ratio`), guardia de generación por bigramas y clasificación en niveles *Exacta*, *Similar* y *Relacionada*.
- **Fichas técnicas con IA verificada (`specs.py`):** extracción rápida por expresiones regulares combinada con **Gemini 3.5 Flash-Lite** (`google-genai`) y verificación literal anti-alucinaciones (`_is_grounded_in_source`).
- **Asistente Analista (`chat.py`):** chatbot *Generative UI* acotado a los productos visibles en pantalla, capaz de generar bloques JSON de tarjetas (`cards`), barras técnicas (`spec_bars`), gráficos de precios (`chart`), árboles de decisión (`diagram`) y búsquedas sugeridas (`suggestions`).
- **Persistencia dual y caché (`storage.py`, `cache.py`):** SQLite en desarrollo local y **Neon PostgreSQL** (`psycopg`) en producción para historial diario de precios, más caché diaria y control de tasa (`30 req/min`) en memoria o Redis opcional.

## Estructura del monorepo

```text
├── backend/                     # API FastAPI + Scrapers + Servicios IA (despliegue en Render)
│   ├── config/stores.yaml       # Tiendas VTEX, sales_channel y reglas de categoría
│   ├── src/pricewatch/
│   │   ├── api/                 # FastAPI, serializers y routes/ (search, catalog, system)
│   │   ├── core/                # config, models, cache (Memoria/Redis), storage (SQLite/PostgreSQL)
│   │   ├── scrapers/            # cliente async/sync + extractores (vtex, ripley, falabella, html)
│   │   ├── services/            # matcher, specs, chat, suggest, analyzer, reporter, notifier
│   │   └── cli.py               # CLI (run, report, serve)
│   ├── tests/                   # Suite de pruebas unitarias e integración (pytest)
│   ├── Dockerfile
│   └── pyproject.toml
├── web/                         # Frontend Next.js 15 + React 19 + Tailwind CSS 4 (despliegue en Vercel)
│   └── src/
│       ├── app/                 # App Router (búsqueda principal y vista /producto)
│       ├── components/          # SearchPanel (SSE), SearchChatSidebar, PriceChart, ProductCards, etc.
│       └── lib/                 # Tipos TypeScript y agrupación multi-tienda (grouping.ts)
├── .github/workflows/           # CI/CD (ci.yml) y monitoreo diario (daily.yml)
├── docker-compose.yml
├── render.yaml
└── run.py                       # Arranque unificado local (Backend + Frontend)
```

## Uso local rápido

### Opción directa (un solo comando)
```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e "./backend[dev]"
python run.py --scrape                                # opcional: poblar catálogo inicial
python run.py                                         # levanta API (:8000) + Web (:3000)
```
Opciones útiles: `python run.py --backend-only`, `python run.py --scrape`.

### 1. Backend manual y pruebas
```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e "./backend[dev]"
cd backend
pytest -q                                             # ejecuta pruebas unitarias e integración
ruff check src tests                                  # verifica estilo y lint
pricewatch run --no-llm                               # scrapea tiendas y guarda en backend/data/pricewatch.db
pricewatch serve --reload                             # levanta la API en http://localhost:8000
```

### 2. Frontend (Next.js)
```bash
cd web
cp .env.example .env.local
npm install
npm run dev                                           # abre http://localhost:3000
```

### 3. Docker
```bash
cp .env.example .env
docker compose up --build                             # API en :8000
docker compose --profile worker run --rm worker       # corrida diaria manual
```

## Despliegue en la nube

- **Render (`render.yaml`):** despliega el backend desde `backend/` con `Dockerfile` y `healthCheckPath: /health`. Variables requeridas: `DATABASE_URL` (Neon PostgreSQL), `CORS_ORIGINS`, `GEMINI_API_KEY` y opcionalmente `REDIS_URL`.
- **Vercel (`web/`):** importa el repositorio con **Root Directory** = `web` y configura `NEXT_PUBLIC_API_URL` apuntando a la URL de Render.
- **GitHub Actions (`.github/workflows/daily.yml`):** ejecuta el monitoreo diario desde `backend/` usando `DATABASE_URL`, `GEMINI_API_KEY` y secretos `SMTP_*`.

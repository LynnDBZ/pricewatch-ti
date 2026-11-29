# PriceWatch TI

Plataforma full-stack de monitoreo de precios y búsqueda inteligente en vivo para tiendas de tecnología (Falabella, Ripley, Promart, Coolbox).

## Estructura del monorepo

```text
├── backend/                     # API FastAPI + RPA + Core (despliegue en Render)
│   ├── config/stores.yaml       # Tiendas y URLs de búsqueda
│   ├── src/pricewatch/
│   │   ├── api/                 # FastAPI + serializers + routes/ (search, catalog, system)
│   │   ├── core/                # config, models, cache (Redis/Memoria), storage (SQLite/Postgres)
│   │   ├── scrapers/            # cliente async/sync + extractores por tienda (falabella, ripley, vtex, html)
│   │   ├── services/            # matcher inteligente, analyzer, reporter IA, notifier, simulate
│   │   └── cli.py               # CLI (run, demo, report, serve)
│   ├── tests/                   # Tests unitarios y de integración + fixtures
│   ├── Dockerfile
│   └── pyproject.toml
├── web/                         # Frontend Next.js 15 + Tailwind (despliegue en Vercel)
│   └── src/
│       ├── app/                 # App Router
│       ├── components/          # SearchPanel (SSE), CatalogPanel, DropsPanel, PriceChart
│       └── lib/                 # Tipos y helpers
├── .github/workflows/           # CI/CD (ci.yml) y cron diario (daily.yml)
├── docker-compose.yml
└── render.yaml
```

## Uso local rápido

### Opción directa (un solo comando)
```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e "./backend[dev]"
python run.py                                         # siembra demo si falta BD y levanta API (:8000) + Web (:3000)
```
Opciones útiles: `python run.py --backend-only`, `python run.py --demo`, `python run.py --scrape`.

### 1. Backend + Demo (sin internet ni PostgreSQL)
```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e "./backend[dev]"
cd backend
pytest -q
pricewatch demo --no-llm                              # genera historial simulado en backend/data/pricewatch.db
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
cp backend/.env.example backend/.env
docker compose up --build                             # API en :8000
docker compose --profile worker run --rm worker       # corrida diaria manual
```

## Despliegue en la nube

- **Render (`render.yaml`):** despliega automáticamente desde `backend/` con `Dockerfile` y `healthCheckPath: /health`. Configura `DATABASE_URL`, `REDIS_URL`, `CORS_ORIGINS` y `ANTHROPIC_API_KEY`.
- **Vercel (`web/`):** importa el repositorio con **Root Directory** = `web` y configura `NEXT_PUBLIC_API_URL` apuntando a tu URL de Render.
- **GitHub Actions (`.github/workflows/daily.yml`):** ejecuta el bot diario desde `backend/` usando `DATABASE_URL`, `ANTHROPIC_API_KEY` y secretos `SMTP_*`.

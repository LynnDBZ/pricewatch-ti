"""Historial dual: SQLite en local/tests y PostgreSQL cuando existe DATABASE_URL."""
from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .models import Item

SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY,
  store TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  image TEXT
);
CREATE TABLE IF NOT EXISTS prices(
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  price REAL NOT NULL,
  currency TEXT NOT NULL,
  PRIMARY KEY(product_id, day)
);
CREATE TABLE IF NOT EXISTS search_cache(
  query_norm TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prices_day ON prices(day);
CREATE INDEX IF NOT EXISTS idx_products_store ON products(store);
"""

POSTGRES_SCHEMA = """
CREATE TABLE IF NOT EXISTS products(
  id SERIAL PRIMARY KEY,
  store TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  image TEXT
);
CREATE TABLE IF NOT EXISTS prices(
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL,
  currency TEXT NOT NULL,
  PRIMARY KEY(product_id, day)
);
CREATE TABLE IF NOT EXISTS search_cache(
  query_norm TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prices_day ON prices(day);
CREATE INDEX IF NOT EXISTS idx_products_store ON products(store);
"""


def _is_postgres(target: str) -> bool:
    return target.startswith(("postgresql://", "postgres://"))


class Database:
    def __init__(self, target: str = "data/pricewatch.db"):
        self.target = target
        self._lock = threading.RLock()
        self.backend = "postgres" if _is_postgres(target) else "sqlite"
        if self.backend == "postgres":
            self._pg_connect()
            with self.conn.transaction(), self.conn.cursor() as cur:
                cur.execute(POSTGRES_SCHEMA)
                cur.execute("ALTER TABLE search_cache ADD COLUMN IF NOT EXISTS hits INTEGER NOT NULL DEFAULT 1")
                cur.execute("ALTER TABLE search_cache ADD COLUMN IF NOT EXISTS updated_at TEXT")
        else:
            if target != ":memory:":
                Path(target).parent.mkdir(parents=True, exist_ok=True)
            self.conn = sqlite3.connect(target, check_same_thread=False)
            self.conn.row_factory = sqlite3.Row
            self.conn.executescript(SQLITE_SCHEMA)
            cols = {r["name"] for r in self.conn.execute("PRAGMA table_info(search_cache)").fetchall()}
            if "hits" not in cols:
                self.conn.execute("ALTER TABLE search_cache ADD COLUMN hits INTEGER NOT NULL DEFAULT 1")
            if "updated_at" not in cols:
                self.conn.execute("ALTER TABLE search_cache ADD COLUMN updated_at TEXT")
            self.conn.commit()

    def _pg_connect(self) -> None:
        import psycopg
        from psycopg.rows import dict_row

        self.conn = psycopg.connect(self.target, row_factory=dict_row, autocommit=True)

    def _ensure_pg_conn(self) -> None:
        if self.backend == "postgres" and getattr(self.conn, "closed", False):
            self._pg_connect()

    @contextmanager
    def _tx(self):
        with self._lock:
            if self.backend == "postgres":
                self._ensure_pg_conn()
                with self.conn.transaction():
                    yield
            else:
                with self.conn:
                    yield

    def _sql(self, query: str) -> str:
        return query.replace("?", "%s") if self.backend == "postgres" else query

    def _pg_query(self, query: str, params: tuple[Any, ...], *, one: bool) -> Any:
        import psycopg

        self._ensure_pg_conn()
        for attempt in range(2):
            try:
                with self.conn.cursor() as cur:
                    cur.execute(query, params)
                    return cur.fetchone() if one else cur.fetchall()
            except psycopg.OperationalError:
                if attempt == 0:
                    self._pg_connect()
                    continue
                raise

    def _fetchall(self, query: str, params: tuple[Any, ...] = ()) -> list[Any]:
        q = self._sql(query)
        with self._lock:
            if self.backend == "postgres":
                return self._pg_query(q, params, one=False)
            return self.conn.execute(q, params).fetchall()

    def _fetchone(self, query: str, params: tuple[Any, ...] = ()) -> Any:
        q = self._sql(query)
        with self._lock:
            if self.backend == "postgres":
                return self._pg_query(q, params, one=True)
            return self.conn.execute(q, params).fetchone()

    def close(self) -> None:
        with self._lock:
            self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *args) -> None:
        self.close()

    def save(self, items: list[Item], day: str) -> None:
        if not items:
            return
        with self._tx():
            for it in items:
                if self.backend == "postgres":
                    with self.conn.cursor() as cur:
                        cur.execute(
                            "INSERT INTO products(store,name,url,image) VALUES(%s,%s,%s,%s) "
                            "ON CONFLICT(url) DO UPDATE SET name=excluded.name, "
                            "image=COALESCE(excluded.image, products.image) RETURNING id",
                            (it.store, it.name, it.url, it.image),
                        )
                        pid = cur.fetchone()["id"]
                        cur.execute(
                            "INSERT INTO prices(product_id,day,price,currency) VALUES(%s,%s,%s,%s) "
                            "ON CONFLICT(product_id,day) DO UPDATE SET "
                            "price=excluded.price, currency=excluded.currency",
                            (pid, day, it.price, it.currency),
                        )
                else:
                    self.conn.execute(
                        "INSERT INTO products(store,name,url,image) VALUES(?,?,?,?) "
                        "ON CONFLICT(url) DO UPDATE SET name=excluded.name, "
                        "image=COALESCE(excluded.image, products.image)",
                        (it.store, it.name, it.url, it.image),
                    )
                    pid = self.conn.execute(
                        "SELECT id FROM products WHERE url=?", (it.url,)
                    ).fetchone()["id"]
                    self.conn.execute(
                        "INSERT OR REPLACE INTO prices(product_id,day,price,currency) VALUES(?,?,?,?)",
                        (pid, day, it.price, it.currency),
                    )

    def prices_on(self, day: str) -> list[Any]:
        return self._fetchall(
            "SELECT p.id AS product_id, p.store, p.name, p.url, pr.price, pr.currency "
            "FROM prices pr JOIN products p ON p.id=pr.product_id WHERE pr.day=? "
            "ORDER BY p.store, p.name",
            (day,),
        )

    def history_before(self, product_id: int, day: str) -> list[tuple[str, float]]:
        rows = self._fetchall(
            "SELECT day, price FROM prices WHERE product_id=? AND day<? ORDER BY day DESC",
            (product_id, day),
        )
        return [(r["day"], float(r["price"])) for r in rows]

    def latest_day(self) -> str | None:
        row = self._fetchone("SELECT MAX(day) AS d FROM prices")
        return row["d"] if row and row["d"] else None

    def list_stores(self) -> list[str]:
        rows = self._fetchall("SELECT DISTINCT store FROM products ORDER BY store")
        return [r["store"] for r in rows]

    def all_series(self) -> list[dict]:
        products = self._fetchall("SELECT id, store, name, url, image FROM products ORDER BY store, name")
        price_rows = self._fetchall(
            "SELECT product_id, day, price, currency FROM prices ORDER BY product_id, day"
        )
        by_pid: dict[int, list[Any]] = {}
        for r in price_rows:
            by_pid.setdefault(r["product_id"], []).append(r)

        out = []
        for p in products:
            rows = by_pid.get(p["id"], [])
            if rows:
                out.append({
                    "id": p["id"],
                    "store": p["store"],
                    "name": p["name"],
                    "url": p["url"],
                    "image": p["image"],
                    "currency": rows[-1]["currency"],
                    "series": [(r["day"], float(r["price"])) for r in rows],
                })
        return out

    def search_catalog(self, query: str = "", store: str | None = None, limit: int = 60) -> list[dict]:
        """Consulta optimizada para la API web: filtra por texto/tienda y agrega métricas."""
        clauses = []
        params: list[Any] = []
        for tok in query.strip().split():
            clauses.append("LOWER(p.name) LIKE ?")
            params.append(f"%{tok.lower()}%")
        if store:
            clauses.append("p.store = ?")
            params.append(store)

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        products = self._fetchall(
            f"SELECT p.id, p.store, p.name, p.url, p.image "
            f"FROM products p LEFT JOIN prices pr ON pr.product_id = p.id {where} "
            f"GROUP BY p.id, p.store, p.name, p.url, p.image "
            f"ORDER BY COALESCE(MAX(pr.day), '') DESC, p.id DESC LIMIT ?",
            (*params, limit),
        )
        if not products:
            return []

        pids = [p["id"] for p in products]
        placeholders = ",".join("?" for _ in pids)
        price_rows = self._fetchall(
            f"SELECT product_id, day, price, currency FROM prices "
            f"WHERE product_id IN ({placeholders}) ORDER BY product_id, day",
            tuple(pids),
        )
        by_pid: dict[int, list[Any]] = {}
        for r in price_rows:
            by_pid.setdefault(r["product_id"], []).append(r)

        out = []
        for p in products:
            rows = by_pid.get(p["id"], [])
            if not rows:
                continue
            prices = [float(r["price"]) for r in rows]
            latest = prices[-1]
            prev = prices[-2] if len(prices) >= 2 else latest
            change_pct = round((latest - prev) / prev * 100, 1) if prev else 0.0
            out.append({
                "id": p["id"],
                "store": p["store"],
                "name": p["name"],
                "url": p["url"],
                "image": p["image"],
                "currency": rows[-1]["currency"],
                "latest_day": rows[-1]["day"],
                "latest_price": round(latest, 2),
                "prev_price": round(prev, 2),
                "min_price": round(min(prices), 2),
                "change_pct": change_pct,
                "series": [{"day": r["day"], "price": float(r["price"])} for r in rows],
            })
        return out

    def get_product(self, product_id: int) -> dict | None:
        p = self._fetchone(
            "SELECT id, store, name, url, image FROM products WHERE id=?", (product_id,)
        )
        if not p:
            return None
        rows = self._fetchall(
            "SELECT day, price, currency FROM prices WHERE product_id=? ORDER BY day",
            (product_id,),
        )
        prices = [float(r["price"]) for r in rows]
        return {
            "id": p["id"],
            "store": p["store"],
            "name": p["name"],
            "url": p["url"],
            "image": p["image"],
            "currency": rows[-1]["currency"] if rows else "PEN",
            "latest_price": round(prices[-1], 2) if prices else None,
            "min_price": round(min(prices), 2) if prices else None,
            "series": [{"day": r["day"], "price": float(r["price"])} for r in rows],
        }

    def history_by_urls(self, urls: list[str]) -> list[dict]:
        """Devuelve series históricas para una lista de URLs de productos."""
        clean = [u for u in dict.fromkeys(urls) if u]
        if not clean:
            return []
        placeholders = ",".join("?" for _ in clean)
        products = self._fetchall(
            f"SELECT id, store, name, url FROM products WHERE url IN ({placeholders})",
            tuple(clean),
        )
        if not products:
            return []
        pids = [p["id"] for p in products]
        p_ph = ",".join("?" for _ in pids)
        rows = self._fetchall(
            f"SELECT product_id, day, price, currency FROM prices "
            f"WHERE product_id IN ({p_ph}) ORDER BY product_id, day",
            tuple(pids),
        )
        by_pid: dict[int, list[Any]] = {}
        for r in rows:
            by_pid.setdefault(r["product_id"], []).append(r)

        out = []
        for p in products:
            prows = by_pid.get(p["id"], [])
            if prows:
                out.append({
                    "store": p["store"],
                    "name": p["name"],
                    "url": p["url"],
                    "currency": prows[-1]["currency"],
                    "series": [{"day": r["day"], "price": float(r["price"])} for r in prows],
                })
        return out

    def get_daily_search(self, query_norm: str, day: str) -> dict | None:
        """Devuelve el resultado cacheado solo si corresponde al día actual."""
        row = self._fetchone(
            "SELECT payload FROM search_cache WHERE query_norm=? AND day=?",
            (query_norm, day),
        )
        if not row:
            return None
        with self._tx():
            if self.backend == "postgres":
                with self.conn.cursor() as cur:
                    cur.execute("UPDATE search_cache SET hits = hits + 1 WHERE query_norm=%s", (query_norm,))
            else:
                self.conn.execute("UPDATE search_cache SET hits = hits + 1 WHERE query_norm=?", (query_norm,))
        return json.loads(row["payload"])

    def save_daily_search(
        self,
        query_norm: str,
        day: str,
        payload: dict,
        *,
        increment_hits: bool = True,
    ) -> None:
        """Guarda/reemplaza el resultado cacheado de la búsqueda para la fecha dada."""
        from datetime import datetime, timezone

        raw = json.dumps(payload, ensure_ascii=False)
        now = datetime.now(timezone.utc).isoformat()
        hits_expr = "search_cache.hits + 1" if increment_hits else "search_cache.hits"
        with self._tx():
            if self.backend == "postgres":
                with self.conn.cursor() as cur:
                    cur.execute(
                        "INSERT INTO search_cache(query_norm,day,payload,hits,updated_at) VALUES(%s,%s,%s,1,%s) "
                        "ON CONFLICT(query_norm) DO UPDATE SET day=excluded.day, payload=excluded.payload, "
                        f"hits={hits_expr}, updated_at=excluded.updated_at",
                        (query_norm, day, raw, now),
                    )
            else:
                self.conn.execute(
                    "INSERT INTO search_cache(query_norm,day,payload,hits,updated_at) VALUES(?,?,?,1,?) "
                    "ON CONFLICT(query_norm) DO UPDATE SET day=excluded.day, payload=excluded.payload, "
                    f"hits={hits_expr}, updated_at=excluded.updated_at",
                    (query_norm, day, raw, now),
                )

    def saved_search_queries(self, limit: int = 20) -> list[dict]:
        """Devuelve búsquedas únicas guardadas en search_cache (sin paginación) ordenadas por popularidad."""
        rows = self._fetchall(
            "SELECT query_norm, day, payload, hits, updated_at FROM search_cache "
            "ORDER BY hits DESC, COALESCE(updated_at, day) DESC LIMIT ?",
            (limit * 4,),
        )
        seen: set[tuple[str, str]] = set()
        out: list[dict] = []
        for r in rows:
            q_norm = (r["query_norm"] or "").strip()
            if not q_norm or ":off" in q_norm:
                continue
            category = "all"
            fallback_raw = q_norm
            if ":" in q_norm:
                cat_part, _, rest = q_norm.partition(":")
                category = cat_part.strip().lower() or "all"
                fallback_raw = rest.strip() or q_norm
            raw_q = fallback_raw
            try:
                data = json.loads(r["payload"])
                q_info = data.get("query") or {}
                raw_q = (q_info.get("raw") or fallback_raw).strip()
                if q_info.get("category"):
                    category = str(q_info["category"]).strip().lower() or category
            except (json.JSONDecodeError, TypeError):
                pass
            key = (category, raw_q.lower())
            if not raw_q or len(raw_q) < 2 or key in seen:
                continue
            seen.add(key)
            out.append({
                "query_norm": q_norm,
                "raw": raw_q,
                "category": category,
                "hits": r["hits"],
            })
            if len(out) >= limit:
                break
        return out

    def recent_searches(self, limit: int = 8) -> list[dict]:
        """Devuelve las últimas búsquedas / tendencias ordenadas por recencia y frecuencia."""
        rows = self._fetchall(
            "SELECT query_norm, day, payload, hits, updated_at FROM search_cache "
            "ORDER BY COALESCE(updated_at, day) DESC, hits DESC LIMIT ?",
            (limit * 3,),
        )
        seen: set[str] = set()
        out: list[dict] = []
        for r in rows:
            try:
                data = json.loads(r["payload"])
                q_info = data.get("query") or {}
                raw_q = (q_info.get("raw") or r["query_norm"]).strip()
                key = raw_q.lower()
                if not raw_q or key in seen:
                    continue
                seen.add(key)
                out.append({
                    "query": raw_q,
                    "core_query": q_info.get("core_query") or r["query_norm"],
                    "total": data.get("total", 0),
                    "day": r["day"],
                    "hits": r["hits"],
                })
                if len(out) >= limit:
                    break
            except (json.JSONDecodeError, TypeError):
                pass
        return out

    def suggest_candidates(self, query: str, limit: int = 120) -> list[str]:
        """Devuelve nombres de productos y búsquedas previas como candidatos para autocompletado."""
        seen: set[str] = set()
        out: list[str] = []

        def _add(text: str | None) -> None:
            clean = (text or "").strip()
            key = clean.lower()
            if clean and key not in seen:
                seen.add(key)
                out.append(clean)

        tokens = [t.lower() for t in query.strip().split() if len(t) >= 2]
        if tokens:
            like_clauses = " OR ".join("LOWER(name) LIKE ?" for _ in tokens)
            like_params = tuple(f"%{t}%" for t in tokens)
            rows = self._fetchall(
                f"SELECT DISTINCT name FROM products WHERE {like_clauses} LIMIT ?",
                (*like_params, limit),
            )
            for r in rows:
                _add(r["name"])

        for item in self.recent_searches(limit=20):
            _add(item.get("query"))

        if len(out) < limit:
            extra_rows = self._fetchall(
                "SELECT name FROM products GROUP BY name ORDER BY MAX(id) DESC LIMIT ?",
                (limit - len(out),),
            )
            for r in extra_rows:
                _add(r["name"])

        return out[:limit]

"""Caché dual: Redis (Upstash) cuando existe REDIS_URL, o memoria local con TTL."""
from __future__ import annotations

import json
import logging
import time
from typing import Any

log = logging.getLogger(__name__)


class CacheBackend:
    """Interfaz asíncrona de caché y rate limiting con respaldo automático en memoria."""

    def __init__(self, redis_url: str | None = None):
        self.redis_url = redis_url
        self._mem: dict[str, tuple[float, str]] = {}
        self._counters: dict[str, tuple[float, int]] = {}
        self._redis = None
        if redis_url:
            try:
                import redis.asyncio as aioredis

                self._redis = aioredis.from_url(redis_url, decode_responses=True)
            except Exception as exc:  # noqa: BLE001
                log.warning("No se pudo inicializar Redis; usando memoria local: %s", exc)

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "memory"

    def _mem_get(self, key: str) -> str | None:
        entry = self._mem.get(key)
        if not entry:
            return None
        exp, val = entry
        if time.monotonic() > exp:
            self._mem.pop(key, None)
            return None
        return val

    def _mem_set(self, key: str, val: str, ttl_sec: int, max_entries: int = 2000) -> None:
        now = time.monotonic()
        if len(self._mem) >= max_entries:
            expired = [k for k, (exp, _) in self._mem.items() if now > exp]
            for k in expired:
                self._mem.pop(k, None)
            while len(self._mem) >= max_entries:
                oldest = next(iter(self._mem))
                self._mem.pop(oldest, None)
        self._mem[key] = (now + ttl_sec, val)

    async def get_json(self, key: str) -> Any | None:
        if self._redis is not None:
            try:
                raw = await self._redis.get(key)
                return json.loads(raw) if raw is not None else None
            except Exception as exc:  # noqa: BLE001
                log.warning("Error leyendo Redis (%s); fallback a memoria", exc)
        raw = self._mem_get(key)
        return json.loads(raw) if raw is not None else None

    async def set_json(self, key: str, value: Any, ttl_sec: int) -> None:
        raw = json.dumps(value, ensure_ascii=False)
        if self._redis is not None:
            try:
                await self._redis.set(key, raw, ex=ttl_sec)
                return
            except Exception as exc:  # noqa: BLE001
                log.warning("Error escribiendo Redis (%s); fallback a memoria", exc)
        self._mem_set(key, raw, ttl_sec)

    async def allow_rate(self, key: str, limit: int, window_sec: int) -> bool:
        """Devuelve True si la clave no supera `limit` peticiones en `window_sec`."""
        if self._redis is not None:
            try:
                pipe = self._redis.pipeline()
                pipe.incr(key)
                pipe.expire(key, window_sec, nx=True)
                count, _ = await pipe.execute()
                return int(count) <= limit
            except Exception as exc:  # noqa: BLE001
                log.warning("Error en rate-limit Redis (%s); fallback a memoria", exc)
        now = time.monotonic()
        exp, count = self._counters.get(key, (now + window_sec, 0))
        if now > exp:
            exp, count = now + window_sec, 0
        count += 1
        self._counters[key] = (exp, count)
        return count <= limit

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()

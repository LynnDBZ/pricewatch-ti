"use client";

import { useEffect, useState } from "react";
import { ExternalLink, LineChart, Search, X } from "lucide-react";
import { API_URL, CatalogItem, formatPrice } from "@/lib/types";
import { PriceChart } from "./PriceChart";

export function CatalogPanel() {
  const [query, setQuery] = useState("");
  const [store, setStore] = useState("");
  const [stores, setStores] = useState<string[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CatalogItem | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (store) params.set("store", store);
        const res = await fetch(`${API_URL}/api/products?${params.toString()}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setItems(data.items || []);
        setStores(data.stores || []);
      } catch {
        // Ignorar abortos o errores temporales
      } finally {
        setLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, store]);

  const modalHi =
    selected && selected.series.length > 0
      ? Math.max(...selected.series.map((p) => p.price))
      : selected?.latest_price || 0;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border-subtle bg-surface p-3 shadow-card">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar historial guardado (ej. Samsung, Lenovo, Televisor)..."
            className="h-9 w-full rounded-lg border border-border-subtle bg-surface-subtle pr-3 pl-9 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/15 focus:outline-none"
          />
        </div>
        <select
          value={store}
          onChange={(e) => setStore(e.target.value)}
          className="h-9 rounded-lg border border-border-subtle bg-surface px-3 text-xs font-medium text-ink focus:border-brand focus:outline-none"
        >
          <option value="">Todas las tiendas</option>
          {stores.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-ink-secondary tabular-nums">
          <strong className="font-semibold text-ink">{items.length}</strong> registros
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
        <div className="max-h-[70vh] overflow-auto pw-scroll">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="sticky top-0 z-10 border-b border-border-subtle bg-surface-subtle/95 text-[11px] font-semibold tracking-wider text-ink-secondary uppercase backdrop-blur-xs">
              <tr>
                <th className="px-3.5 py-2.5">Producto</th>
                <th className="px-3.5 py-2.5">Tienda</th>
                <th className="px-3.5 py-2.5 text-right">Precio actual</th>
                <th className="px-3.5 py-2.5 text-right">Mínimo</th>
                <th className="px-3.5 py-2.5 text-right">Variación</th>
                <th className="px-3.5 py-2.5">Evolución</th>
                <th className="px-3.5 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                    Consultando historial...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                    No hay productos guardados que coincidan. Realiza búsquedas arriba o ejecuta{" "}
                    <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs">
                      python run.py --scrape
                    </code>
                    .
                  </td>
                </tr>
              ) : (
                items.map((it) => (
                  <tr key={it.id} className="transition-colors hover:bg-surface-subtle/60">
                    <td className="max-w-xs px-3.5 py-2.5 font-medium text-ink">
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="line-clamp-2 transition-colors hover:text-brand"
                      >
                        {it.name}
                      </a>
                    </td>
                    <td className="px-3.5 py-2.5 text-ink-secondary">{it.store}</td>
                    <td className="px-3.5 py-2.5 text-right font-semibold text-ink tabular-nums">
                      {formatPrice(it.currency, it.latest_price)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold text-discount tabular-nums">
                      {formatPrice(it.currency, it.min_price)}
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right font-semibold tabular-nums ${
                        it.change_pct < 0
                          ? "text-discount"
                          : it.change_pct > 0
                            ? "text-card-deal"
                            : "text-ink-muted"
                      }`}
                    >
                      {it.change_pct > 0 ? `+${it.change_pct}%` : `${it.change_pct}%`}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <PriceChart series={it.series} currency={it.currency} compact />
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(it)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-semibold text-ink transition hover:border-border-strong hover:bg-surface-subtle"
                      >
                        <LineChart className="h-3.5 w-3.5" />
                        Historial
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div className="w-full max-w-2xl rounded-2xl border border-border-subtle bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="text-xs font-semibold text-brand">{selected.store}</span>
                <h3 className="mt-1 text-base font-bold text-ink">{selected.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Cerrar gráfico"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-border-subtle bg-surface-subtle/50 p-3">
                <div className="text-[11px] font-medium text-ink-secondary">Mínimo histórico</div>
                <div className="mt-0.5 text-base font-bold text-discount tabular-nums">
                  {formatPrice(selected.currency, selected.min_price)}
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-surface-subtle/50 p-3">
                <div className="text-[11px] font-medium text-ink-secondary">
                  Actual ({selected.latest_day})
                </div>
                <div className="mt-0.5 text-base font-bold text-ink tabular-nums">
                  {formatPrice(selected.currency, selected.latest_price)}
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-surface-subtle/50 p-3">
                <div className="text-[11px] font-medium text-ink-secondary">Máximo</div>
                <div className="mt-0.5 text-base font-bold text-ink tabular-nums">
                  {formatPrice(selected.currency, modalHi)}
                </div>
              </div>
            </div>

            <div className="mt-4">
              <PriceChart series={selected.series} currency={selected.currency} />
            </div>

            <div className="mt-5 flex items-center justify-end border-t border-border-subtle pt-4">
              <a
                href={selected.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-hover"
              >
                Ir al producto
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

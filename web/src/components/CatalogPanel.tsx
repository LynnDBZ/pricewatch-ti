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

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar historial guardado en BD (ej. Samsung, Lenovo, Televisor)..."
            className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2 pr-3 pl-9 text-sm text-gray-900 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={store}
          onChange={(e) => setStore(e.target.value)}
          className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700 focus:border-teal-700 focus:outline-none"
        >
          <option value="">Todas las tiendas</option>
          {stores.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-600 uppercase">
              <tr>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Tienda</th>
                <th className="px-4 py-3 text-right">Precio actual</th>
                <th className="px-4 py-3 text-right">Mínimo</th>
                <th className="px-4 py-3 text-right">Variación</th>
                <th className="px-4 py-3">Evolución</th>
                <th className="px-4 py-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    Consultando historial...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    No hay productos guardados que coincidan. Realiza búsquedas arriba o ejecuta{" "}
                    <code className="rounded bg-gray-100 px-1.5 py-0.5">python run.py --scrape</code>.
                  </td>
                </tr>
              ) : (
                items.map((it) => (
                  <tr key={it.id} className="hover:bg-gray-50/70">
                    <td className="max-w-xs px-4 py-3 font-medium text-gray-900">
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="line-clamp-2 hover:text-teal-700"
                      >
                        {it.name}
                      </a>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{it.store}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-teal-800 tabular-nums">
                      {formatPrice(it.currency, it.latest_price)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-700 tabular-nums">
                      {formatPrice(it.currency, it.min_price)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                        it.change_pct < 0
                          ? "text-emerald-600"
                          : it.change_pct > 0
                            ? "text-rose-600"
                            : "text-gray-400"
                      }`}
                    >
                      {it.change_pct > 0 ? `+${it.change_pct}%` : `${it.change_pct}%`}
                    </td>
                    <td className="px-4 py-3">
                      <PriceChart series={it.series} currency={it.currency} compact />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(it)}
                        className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/40 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-gray-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs font-semibold text-gray-700">
                  {selected.store}
                </span>
                <h3 className="mt-2 text-base font-bold text-gray-900">{selected.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5">
              <PriceChart series={selected.series} currency={selected.currency} />
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4">
              <span className="text-sm text-gray-600">
                Último registro ({selected.latest_day}):{" "}
                <strong className="font-mono text-teal-800">
                  {formatPrice(selected.currency, selected.latest_price)}
                </strong>
              </span>
              <a
                href={selected.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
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

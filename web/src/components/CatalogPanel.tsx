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
        const data = await res.json();
        setItems(data.items || []);
        setStores(data.stores || []);
      } catch {
        // Ignorar abortos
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
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar catálogo guardado en BD (ej. Lenovo, Asus, MacBook)..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={store}
          onChange={(e) => setStore(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
        >
          <option value="">Todas las tiendas</option>
          {stores.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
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
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Consultando catálogo...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No hay productos guardados que coincidan. Ejecuta{" "}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5">python run.py --scrape</code>{" "}
                    o <code className="rounded bg-slate-100 px-1.5 py-0.5">pricewatch run</code>.
                  </td>
                </tr>
              ) : (
                items.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="max-w-xs px-4 py-3 font-medium text-slate-900">
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="line-clamp-2 hover:text-indigo-600"
                      >
                        {it.name}
                      </a>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{it.store}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatPrice(it.currency, it.latest_price)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                      {formatPrice(it.currency, it.min_price)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${
                        it.change_pct < 0
                          ? "text-emerald-600"
                          : it.change_pct > 0
                            ? "text-rose-600"
                            : "text-slate-400"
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
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {selected.store}
                </span>
                <h3 className="mt-2 text-base font-bold text-slate-900">{selected.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5">
              <PriceChart series={selected.series} currency={selected.currency} />
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
              <span className="text-sm text-slate-600">
                Último registro ({selected.latest_day}):{" "}
                <strong className="text-slate-900">
                  {formatPrice(selected.currency, selected.latest_price)}
                </strong>
              </span>
              <a
                href={selected.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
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

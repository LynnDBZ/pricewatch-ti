"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ExternalLink, TrendingDown } from "lucide-react";
import { API_URL, DropsResponse, formatPrice } from "@/lib/types";

export function DropsPanel() {
  const [data, setData] = useState<DropsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_URL}/api/drops`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Cargando reporte diario de bajadas...
      </div>
    );
  }

  if (!data || !data.facts) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Aún no hay datos analizados en la base de datos.
      </div>
    );
  }

  const { facts } = data;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Fecha analizada</div>
          <div className="mt-1 text-lg font-bold text-slate-900">{facts.date}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Productos monitoreados</div>
          <div className="mt-1 text-lg font-bold text-slate-900">{facts.products_tracked}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Bajadas detectadas</div>
          <div className="mt-1 text-lg font-bold text-emerald-600">{facts.drops_total}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Subidas detectadas</div>
          <div className="mt-1 text-lg font-bold text-rose-600">{facts.rises_total}</div>
        </div>
      </div>

      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-sm text-slate-800">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-indigo-700 uppercase">
          <TrendingDown className="h-4 w-4" />
          Resumen verificado
        </div>
        {data.summary}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Tienda</th>
                <th className="px-4 py-3 text-right">Antes</th>
                <th className="px-4 py-3 text-right">Ahora</th>
                <th className="px-4 py-3 text-right">Ahorro</th>
                <th className="px-4 py-3 text-right">Cambio</th>
                <th className="px-4 py-3">Señal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {facts.top_drops.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No hubo bajadas de al menos {facts.threshold_pct}% en esta fecha.
                  </td>
                </tr>
              ) : (
                facts.top_drops.map((d) => (
                  <tr key={d.url} className="hover:bg-slate-50/70">
                    <td className="max-w-xs px-4 py-3 font-medium text-slate-900">
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-indigo-600"
                      >
                        <span className="line-clamp-2">{d.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{d.store}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-500 line-through">
                      {formatPrice(d.currency, d.price_before)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                      {formatPrice(d.currency, d.price_now)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-emerald-700">
                      {formatPrice(d.currency, d.saving_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-600">
                      <span className="inline-flex items-center gap-0.5">
                        <ArrowDownRight className="h-3.5 w-3.5" />
                        {d.change_pct}%
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {d.lowest_in_window ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          Mínimo {facts.window_days}d
                        </span>
                      ) : (d.vs_window_avg_pct ?? 0) <= -10 ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          Bajo vs. promedio
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

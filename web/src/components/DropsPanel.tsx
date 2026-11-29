"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ExternalLink, TrendingDown } from "lucide-react";
import { API_URL, DropsResponse, formatPrice } from "@/lib/types";

export function DropsPanel() {
  const [data, setData] = useState<DropsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_URL}/api/drops`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
        Cargando reporte diario de bajadas...
      </div>
    );
  }

  if (!data || !data.facts) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">
        Aún no hay datos analizados en la base de datos.
      </div>
    );
  }

  const { facts } = data;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-500">Fecha analizada</div>
          <div className="mt-1 font-mono text-lg font-bold text-gray-900">{facts.date}</div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-500">Productos monitoreados</div>
          <div className="mt-1 font-mono text-lg font-bold text-gray-900">
            {facts.products_tracked}
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-500">Bajadas detectadas</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700">
            {facts.drops_total}
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="text-xs text-gray-500">Subidas detectadas</div>
          <div className="mt-1 font-mono text-lg font-bold text-rose-600">{facts.rises_total}</div>
        </div>
      </div>

      <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-4 text-sm text-gray-800">
        <div className="mb-1 flex items-center gap-1.5 font-mono text-xs font-semibold text-teal-800 uppercase">
          <TrendingDown className="h-4 w-4" />
          Resumen verificado
        </div>
        {data.summary}
      </div>

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-600 uppercase">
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
            <tbody className="divide-y divide-gray-100">
              {facts.top_drops.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                    No hubo bajadas de al menos {facts.threshold_pct}% en esta fecha.
                  </td>
                </tr>
              ) : (
                facts.top_drops.map((d) => (
                  <tr key={d.url} className="hover:bg-gray-50/70">
                    <td className="max-w-xs px-4 py-3 font-medium text-gray-900">
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-teal-700"
                      >
                        <span className="line-clamp-2">{d.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                      </a>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{d.store}</td>
                    <td className="px-4 py-3 text-right font-mono text-gray-400 line-through tabular-nums">
                      {formatPrice(d.currency, d.price_before)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-teal-800 tabular-nums">
                      {formatPrice(d.currency, d.price_now)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-emerald-700 tabular-nums">
                      {formatPrice(d.currency, d.saving_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-600 tabular-nums">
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
                        <span className="text-xs text-gray-400">—</span>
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

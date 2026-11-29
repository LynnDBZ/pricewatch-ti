"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ExternalLink } from "lucide-react";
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
      <div className="rounded-xl border border-border-subtle bg-surface p-8 text-center text-sm text-ink-secondary shadow-card">
        Cargando reporte diario de bajadas...
      </div>
    );
  }

  if (!data || !data.facts) {
    return (
      <div className="rounded-xl border border-border-subtle bg-surface p-8 text-center text-sm text-ink-secondary shadow-card">
        Aún no hay datos analizados en la base de datos.
      </div>
    );
  }

  const { facts } = data;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border-subtle bg-surface px-4 py-3.5 shadow-card">
          <div className="text-xs font-medium text-ink-secondary">Fecha analizada</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-ink tabular-nums">
            {facts.date}
          </div>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-4 py-3.5 shadow-card">
          <div className="text-xs font-medium text-ink-secondary">Productos monitoreados</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-ink tabular-nums">
            {facts.products_tracked}
          </div>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-4 py-3.5 shadow-card">
          <div className="text-xs font-medium text-ink-secondary">Bajadas detectadas</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-discount tabular-nums">
            {facts.drops_total}
          </div>
        </div>
        <div className="rounded-xl border border-border-subtle bg-surface px-4 py-3.5 shadow-card">
          <div className="text-xs font-medium text-ink-secondary">Subidas detectadas</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-card-deal tabular-nums">
            {facts.rises_total}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-brand-border/70 bg-brand-soft/50 px-4 py-3 text-[13px] leading-relaxed text-ink">
        <div className="mb-1 text-[11px] font-semibold tracking-wider text-brand uppercase">
          Lectura del día
        </div>
        {data.summary}
      </div>

      <div className="overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
        <div className="overflow-x-auto pw-scroll">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-border-subtle bg-surface-subtle/80 text-[11px] font-semibold tracking-wider text-ink-secondary uppercase">
              <tr>
                <th className="px-3.5 py-2.5">Producto</th>
                <th className="px-3.5 py-2.5">Tienda</th>
                <th className="px-3.5 py-2.5 text-right">Antes</th>
                <th className="px-3.5 py-2.5 text-right">Ahora</th>
                <th className="px-3.5 py-2.5 text-right">Variación</th>
                <th className="px-3.5 py-2.5">Señal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {facts.top_drops.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-ink-secondary">
                    No hubo bajadas de al menos {facts.threshold_pct}% en esta fecha.
                  </td>
                </tr>
              ) : (
                facts.top_drops.map((d) => (
                  <tr key={d.url} className="transition-colors hover:bg-surface-subtle/60">
                    <td className="max-w-xs px-3.5 py-2.5 font-medium text-ink">
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 transition-colors hover:text-brand"
                      >
                        <span className="line-clamp-2">{d.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      </a>
                    </td>
                    <td className="px-3.5 py-2.5 text-ink-secondary">{d.store}</td>
                    <td className="px-3.5 py-2.5 text-right text-ink-muted line-through tabular-nums">
                      {formatPrice(d.currency, d.price_before)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-bold text-ink tabular-nums">
                      {formatPrice(d.currency, d.price_now)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1 rounded-md bg-discount-bg px-2 py-0.5 text-xs font-semibold text-discount">
                        <ArrowDownRight className="h-3.5 w-3.5" />
                        {d.change_pct}% (-{formatPrice(d.currency, d.saving_amount)})
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      {d.lowest_in_window ? (
                        <span className="rounded-md bg-discount-bg px-2 py-0.5 text-xs font-semibold text-discount">
                          Mínimo {facts.window_days}d
                        </span>
                      ) : (d.vs_window_avg_pct ?? 0) <= -10 ? (
                        <span className="rounded-md bg-warn-bg px-2 py-0.5 text-xs font-semibold text-warn">
                          Bajo promedio
                        </span>
                      ) : (
                        <span className="text-xs text-ink-muted">—</span>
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

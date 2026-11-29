"use client";

import { useState } from "react";
import { PricePoint, formatPrice } from "@/lib/types";

interface PriceChartProps {
  series: PricePoint[];
  currency: string;
  compact?: boolean;
}

export function PriceChart({ series, currency, compact = false }: PriceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length < 2) {
    return (
      <div className="flex h-10 items-center text-xs text-slate-400">
        Sin historial suficiente
      </div>
    );
  }

  const w = compact ? 140 : 560;
  const h = compact ? 36 : 200;
  const padX = compact ? 4 : 18;
  const padY = compact ? 4 : 20;

  const values = series.map((p) => p.price);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;

  const coords = series.map((pt, i) => {
    const x = padX + (i * (w - padX * 2)) / (series.length - 1);
    const y = h - padY - ((pt.price - lo) / span) * (h - padY * 2);
    return { x, y, ...pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const isDownOrEqual = values[values.length - 1] <= values[0];
  const stroke = isDownOrEqual ? "#16a34a" : "#dc2626";

  if (compact) {
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible">
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
      </svg>
    );
  }

  const area = `${coords[0].x.toFixed(1)},${h - padY} ${polyline} ${coords[coords.length - 1].x.toFixed(1)},${h - padY}`;
  const active = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>
          Mínimo: <strong className="text-emerald-700">{formatPrice(currency, lo)}</strong>
        </span>
        {active ? (
          <span className="rounded bg-slate-900 px-2 py-0.5 font-medium text-white">
            {active.day}: {formatPrice(currency, active.price)}
          </span>
        ) : (
          <span>Pasa el cursor sobre los puntos para ver detalle</span>
        )}
        <span>
          Máximo: <strong className="text-slate-700">{formatPrice(currency, hi)}</strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full rounded-xl border border-slate-200 bg-slate-50/70"
      >
        <polygon fill={isDownOrEqual ? "rgba(22,163,74,0.12)" : "rgba(220,38,38,0.10)"} points={area} />
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
        {coords.map((c, idx) => (
          <g key={c.day}>
            <circle
              cx={c.x}
              cy={c.y}
              r={hoverIdx === idx ? 5.5 : 3.5}
              fill={hoverIdx === idx ? "#0f172a" : stroke}
              stroke="#ffffff"
              strokeWidth="1.5"
              className="cursor-pointer transition-all"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          </g>
        ))}
      </svg>

      <div className="flex justify-between text-[11px] text-slate-400">
        <span>{series[0].day}</span>
        <span>{series[series.length - 1].day}</span>
      </div>
    </div>
  );
}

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
      <div className="flex h-10 items-center text-xs text-gray-400">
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
  const span = hi - lo;

  const coords = series.map((pt, i) => {
    const x = padX + (i * (w - padX * 2)) / (series.length - 1);
    const y = span === 0 ? h / 2 : h - padY - ((pt.price - lo) / span) * (h - padY * 2);
    return { x, y, ...pt };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const isDownOrEqual = values[values.length - 1] <= values[0];
  const stroke = isDownOrEqual ? "#0f766e" : "#dc2626";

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
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>
          Mínimo: <strong className="text-emerald-700">{formatPrice(currency, lo)}</strong>
        </span>
        {active ? (
          <span className="rounded bg-gray-900 px-2 py-0.5 font-medium text-white">
            {active.day}: {formatPrice(currency, active.price)}
          </span>
        ) : (
          <span>Pasa el cursor sobre los puntos para ver detalle</span>
        )}
        <span>
          Máximo: <strong className="text-gray-700">{formatPrice(currency, hi)}</strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full cursor-crosshair rounded-lg border border-gray-200 bg-gray-50/70 select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <polygon fill={isDownOrEqual ? "rgba(15,118,110,0.12)" : "rgba(220,38,38,0.10)"} points={area} />
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polyline}
        />
        {active && (
          <line
            x1={active.x}
            y1={padY / 2}
            x2={active.x}
            y2={h - padY / 2}
            stroke="#94a3b8"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}
        {coords.map((c, idx) => {
          const prevX = idx === 0 ? 0 : (coords[idx - 1].x + c.x) / 2;
          const nextX = idx === coords.length - 1 ? w : (c.x + coords[idx + 1].x) / 2;
          return (
            <g
              key={c.day}
              onMouseEnter={() => setHoverIdx(idx)}
              onClick={() => setHoverIdx(idx)}
            >
              <rect
                x={prevX}
                y={0}
                width={Math.max(1, nextX - prevX)}
                height={h}
                fill="transparent"
              />
              <circle
                cx={c.x}
                cy={c.y}
                r={hoverIdx === idx ? 5.5 : 3.5}
                fill={hoverIdx === idx ? "#111827" : stroke}
                stroke="#ffffff"
                strokeWidth="1.5"
                className="pointer-events-none transition-all"
              />
            </g>
          );
        })}
      </svg>

      <div className="flex justify-between text-[11px] text-gray-400">
        <span>{series[0].day}</span>
        <span>{series[series.length - 1].day}</span>
      </div>
    </div>
  );
}

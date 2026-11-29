"use client";

import Link from "next/link";
import { ArrowUpRight, Cpu } from "lucide-react";
import { ProductGroup, formatPrice, getSpecSummaryLine } from "@/lib/types";
import {
  TIER_LABEL,
  TIER_STYLE,
  discountPct,
  saveProductGroup,
  storeTagClass,
} from "@/lib/grouping";

interface ProductCardProps {
  group: ProductGroup;
  onCompare: (key: string) => void;
}

export function ProductListRow({ group: g, onCompare }: ProductCardProps) {
  const it = g.primary;
  const best = g.offers[0];
  const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));
  const specLine = getSpecSummaryLine(it.specs);
  const disc = discountPct(best.list_price, best.price);

  return (
    <div className="flex flex-col justify-between gap-4 px-4 py-3.5 transition hover:bg-gray-50/80 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white p-1">
          {it.image ? (
            <img
              src={it.image}
              alt={it.name}
              className="max-h-full max-w-full object-contain"
              loading="lazy"
            />
          ) : (
            <Cpu className="h-5 w-5 text-gray-300" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                storeNames.length > 1
                  ? "border-teal-200 bg-teal-50 text-teal-800"
                  : storeTagClass(storeNames[0])
              }`}
            >
              {storeNames.length > 1
                ? `${storeNames.length} tiendas (${storeNames.join(", ")})`
                : storeNames[0]}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                TIER_STYLE[g.bestTier]
              }`}
            >
              {TIER_LABEL[g.bestTier]} {g.bestScore}%
            </span>
          </div>

          <h3 className="mt-0.5 line-clamp-1 text-sm font-medium text-gray-900">{it.name}</h3>

          <p className="mt-0.5 truncate font-mono text-[11px] text-gray-500">
            {specLine || "Sin ficha técnica detallada"}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
        <div className="text-right">
          {best.card_price && (
            <div className="flex items-center justify-end gap-1.5">
              <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                {best.card_name || "Tarjeta"}
              </span>
              <span className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                {formatPrice(best.currency, best.card_price)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-end gap-1.5">
            {disc && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                -{disc}%
              </span>
            )}
            <span className="font-mono text-base font-semibold text-teal-800 tabular-nums">
              {g.offers.length > 1 && g.bestPrice < g.maxPrice ? "Desde " : ""}
              {formatPrice(best.currency, g.bestPrice)}
            </span>
          </div>
          {best.list_price && (
            <div className="font-mono text-[11px] text-gray-400 line-through tabular-nums">
              Antes {formatPrice(best.currency, best.list_price)}
            </div>
          )}
          {g.offers.length > 1 && (
            <div className="font-mono text-[10px] text-emerald-700">mejor en {best.store}</div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onCompare(g.key)}
            className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800"
          >
            {g.offers.length > 1 ? `Ver precios (${g.offers.length})` : "Ficha"}
          </button>
          <Link
            href={`/producto?key=${encodeURIComponent(g.key)}`}
            onClick={() => saveProductGroup(g)}
            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800"
          >
            Abrir
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ProductGridCard({ group: g, onCompare }: ProductCardProps) {
  const it = g.primary;
  const best = g.offers[0];
  const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));
  const summaryLine = getSpecSummaryLine(it.specs);
  const disc = discountPct(best.list_price, best.price);

  return (
    <article className="flex flex-col justify-between rounded-lg border border-gray-200 bg-white p-4 transition hover:border-teal-400">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`truncate rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
              storeNames.length > 1
                ? "border-teal-200 bg-teal-50 text-teal-800"
                : storeTagClass(storeNames[0])
            }`}
          >
            {storeNames.length > 1 ? `${storeNames.length} tiendas` : storeNames[0]}
          </span>
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
              TIER_STYLE[g.bestTier]
            }`}
          >
            {TIER_LABEL[g.bestTier]} {g.bestScore}%
          </span>
        </div>

        <div className="my-3 flex h-32 items-center justify-center rounded-md border border-gray-100 bg-white p-2">
          {it.image ? (
            <img
              src={it.image}
              alt={it.name}
              className="max-h-full max-w-full object-contain"
              loading="lazy"
            />
          ) : (
            <Cpu className="h-8 w-8 text-gray-300" />
          )}
        </div>

        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-medium text-gray-900">{it.name}</h3>

        <div className="mt-2 space-y-1">
          {best.card_price && (
            <div className="flex items-center gap-1.5">
              <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                {best.card_name || "Tarjeta"}
              </span>
              <span className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                {formatPrice(best.currency, best.card_price)}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-lg font-semibold text-teal-800 tabular-nums">
              {g.offers.length > 1 && g.bestPrice < g.maxPrice ? "Desde " : ""}
              {formatPrice(best.currency, g.bestPrice)}
            </span>
            {disc && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                -{disc}%
              </span>
            )}
            {g.offers.length > 1 && (
              <span className="font-mono text-[11px] font-medium text-emerald-700">
                en {best.store}
              </span>
            )}
          </div>
          {best.list_price && (
            <div className="font-mono text-[11px] text-gray-400 line-through tabular-nums">
              Antes {formatPrice(best.currency, best.list_price)}
            </div>
          )}
        </div>

        {summaryLine && (
          <p className="mt-2 line-clamp-2 font-mono text-[11px] text-gray-500">{summaryLine}</p>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
        <button
          type="button"
          onClick={() => onCompare(g.key)}
          className="text-xs font-medium text-teal-800 underline decoration-teal-200 underline-offset-4 hover:decoration-teal-800"
        >
          {g.offers.length > 1 ? `Comparar ${g.offers.length} tiendas` : "Ver ficha técnica"}
        </button>
        <Link
          href={`/producto?key=${encodeURIComponent(g.key)}`}
          onClick={() => saveProductGroup(g)}
          className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
        >
          Abrir
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}

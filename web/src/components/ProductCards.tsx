"use client";

import Link from "next/link";
import { ArrowUpRight, Cpu } from "lucide-react";
import { LiveMatchItem, MatchTier, ProductGroup, getSpecSummaryLine } from "@/lib/types";
import { discountPct, saveProductGroup } from "@/lib/grouping";
import { PriceDisplay } from "./PriceDisplay";
import { StoreBadge } from "./StoreBadge";

interface ProductCardProps {
  group: ProductGroup;
  onCompare: (key: string) => void;
}

function tierDisplay(tier: MatchTier, score: number): { label: string; cls: string } {
  if (tier === "exact") {
    return { label: "Exacta", cls: "font-semibold text-brand" };
  }
  if (tier === "similar") {
    return {
      label: `Similar ${Math.round(score)}%`,
      cls: "font-medium text-warn tabular-nums",
    };
  }
  return { label: "Relacionada", cls: "text-ink-muted" };
}

function cleanKicker(item: LiveMatchItem): string {
  const brand = item.specs?.attributes?.Marca || item.specs?.attributes?.marca;
  if (brand && !/^(gen[eé]rico|sin marca|no especifica)$/i.test(brand.trim())) {
    return brand.trim();
  }
  const cat = item.specs?.category;
  if (cat && !/^(producto|otro|gen[eé]rico)$/i.test(cat.trim())) {
    return cat.charAt(0).toUpperCase() + cat.slice(1);
  }
  return item.department && item.department !== "otros" ? item.department : "Retail PE";
}

function cleanSpecsText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\bGEN[EÉ]RICO\s*·?\s*/gi, "")
    .replace(/\s+·\s+$/g, "")
    .trim();
}

export function ProductListRow({ group: g, onCompare }: ProductCardProps) {
  const it = g.primary;
  const best = g.offers[0];
  const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));
  const specLine = cleanSpecsText(getSpecSummaryLine(it.specs));
  const disc = discountPct(best.list_price, best.price);
  const tierMeta = tierDisplay(g.bestTier, g.bestScore);

  return (
    <div className="group flex flex-col justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 shadow-card transition-all hover:border-border-strong hover:shadow-card-hover sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-surface-subtle p-1.5">
          {it.image ? (
            <img
              src={it.image}
              alt={it.name}
              className="max-h-full max-w-full object-contain mix-blend-multiply"
              loading="lazy"
            />
          ) : (
            <Cpu className="h-5 w-5 text-ink-muted" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <StoreBadge bestStore={best.store} stores={storeNames} variant="inline" />
            <span className={tierMeta.cls}>{tierMeta.label}</span>
            {disc && (
              <>
                <span className="text-border-strong">·</span>
                <span className="rounded bg-discount-bg px-1.5 py-0.5 text-[10px] font-bold text-discount tabular-nums">
                  -{disc}%
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onCompare(g.key)}
            className="mt-0.5 line-clamp-1 text-left text-sm font-semibold text-ink transition-colors group-hover:text-brand"
          >
            {it.name}
          </button>

          <p className="mt-0.5 truncate text-xs text-ink-secondary">
            {specLine || cleanKicker(it)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
        <PriceDisplay
          currency={best.currency}
          price={g.bestPrice}
          listPrice={best.list_price}
          cardPrice={best.card_price}
          cardName={best.card_name}
          size="sm"
          align="right"
        />

        <div className="flex items-center gap-1.5">
          <Link
            href={`/producto?key=${encodeURIComponent(g.key)}`}
            onClick={() => saveProductGroup(g)}
            className={`inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition ${
              g.offers.length > 1
                ? "border border-brand-border/70 bg-brand-soft text-brand hover:bg-teal-100/70"
                : "bg-surface-subtle text-ink hover:bg-surface-hover"
            }`}
          >
            {g.offers.length > 1 ? `Comparar (${g.offers.length})` : "Ver ficha"}
          </Link>
          <button
            type="button"
            onClick={() => onCompare(g.key)}
            title="Vista rápida lateral"
            aria-label={`Vista rápida de ${it.name}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle text-ink-secondary transition hover:border-border-strong hover:text-ink"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductGridCard({ group: g, onCompare }: ProductCardProps) {
  const it = g.primary;
  const best = g.offers[0];
  const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));
  const summaryLine = cleanSpecsText(getSpecSummaryLine(it.specs));
  const disc = discountPct(best.list_price, best.price);
  const tierMeta = tierDisplay(g.bestTier, g.bestScore);
  const kicker = cleanKicker(it);

  return (
    <article className="group flex flex-col rounded-xl border border-border-subtle bg-surface p-3 shadow-card transition-all duration-150 hover:border-border-strong hover:shadow-card-hover">
      {/* Bloque 1: Escenario de imagen sin card dentro de card */}
      <button
        type="button"
        onClick={() => onCompare(g.key)}
        className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[8px] bg-surface-subtle p-3 text-left"
      >
        {it.image ? (
          <img
            src={it.image}
            alt={it.name}
            className="max-h-full max-w-full object-contain mix-blend-multiply transition-transform duration-200 group-hover:scale-[1.03]"
            loading="lazy"
          />
        ) : (
          <Cpu className="h-8 w-8 text-ink-muted" />
        )}

        <div className="absolute top-2 left-2">
          <StoreBadge bestStore={best.store} stores={storeNames} variant="overlay" />
        </div>

        {disc && (
          <span className="absolute top-2 right-2 rounded-md bg-discount px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
            -{disc}%
          </span>
        )}
      </button>

      {/* Bloque 2: Metadato discreto + Título + Specs */}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate font-medium text-ink-muted">{kicker}</span>
        <span className={`shrink-0 ${tierMeta.cls}`}>{tierMeta.label}</span>
      </div>

      <button
        type="button"
        onClick={() => onCompare(g.key)}
        className="mt-1 line-clamp-2 min-h-[2.3rem] text-left text-[13.5px] leading-[1.35] font-semibold text-ink transition-colors group-hover:text-brand"
      >
        {it.name}
      </button>

      <p className="mt-1 line-clamp-1 min-h-[1rem] text-xs text-ink-secondary">
        {summaryLine || " "}
      </p>

      {/* Bloque 3: Precio tabular */}
      <div className="mt-auto pt-3">
        <PriceDisplay
          currency={best.currency}
          price={g.bestPrice}
          listPrice={best.list_price}
          cardPrice={best.card_price}
          cardName={best.card_name}
          size="md"
          reserveSecondarySpace
        />
      </div>

      {/* Bloque 4: Footer silencioso */}
      <div className="mt-3 flex items-center gap-2 border-t border-border-subtle pt-2.5">
        <Link
          href={`/producto?key=${encodeURIComponent(g.key)}`}
          onClick={() => saveProductGroup(g)}
          className={`flex h-8 flex-1 items-center justify-center rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition ${
            g.offers.length > 1
              ? "border border-brand-border/70 bg-brand-soft text-brand hover:bg-teal-100/70"
              : "bg-surface-subtle text-ink hover:bg-surface-hover"
          }`}
        >
          {g.offers.length > 1 ? `Comparar ${g.offers.length} tiendas` : "Ver ficha"}
        </Link>

        <button
          type="button"
          onClick={() => onCompare(g.key)}
          title="Vista rápida lateral"
          aria-label={`Vista rápida de ${it.name}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle text-ink-secondary transition hover:border-border-strong hover:text-ink"
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}

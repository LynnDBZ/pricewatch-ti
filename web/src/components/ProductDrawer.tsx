"use client";

import Link from "next/link";
import { ArrowUpRight, Cpu, X } from "lucide-react";
import { ProductGroup, formatPrice, getSpecEntries } from "@/lib/types";
import { saveProductGroup } from "@/lib/grouping";
import { PriceDisplay } from "./PriceDisplay";
import { StoreBadge } from "./StoreBadge";

interface ProductDrawerProps {
  group: ProductGroup;
  onClose: () => void;
}

export function ProductDrawer({ group, onClose }: ProductDrawerProps) {
  const specEntries = getSpecEntries(group.primary.specs);
  const best = group.offers[0];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-border-subtle bg-surface shadow-2xl">
        {/* Header sticky */}
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-ink-secondary">
              <span className="font-semibold text-ink">
                {group.offers.length} {group.offers.length === 1 ? "tienda" : "tiendas"}
              </span>
              <span className="text-border-strong">·</span>
              <span>Coincidencia {Math.round(group.bestScore)}%</span>
              <span className="text-border-strong">·</span>
              <Link
                href={`/producto?key=${encodeURIComponent(group.key)}`}
                onClick={() => saveProductGroup(group)}
                className="inline-flex items-center gap-0.5 font-semibold text-brand hover:underline"
              >
                Abrir vista completa
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
            <h3 className="mt-1.5 text-sm leading-snug font-semibold text-ink">
              {group.primary.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Cuerpo scrollable */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pw-scroll px-5 py-4">
          <div className="space-y-3">
            <div className="flex h-44 w-full items-center justify-center rounded-xl bg-surface-subtle p-4">
              {group.primary.image ? (
                <img
                  src={group.primary.image}
                  alt={group.primary.name}
                  className="max-h-full max-w-full object-contain mix-blend-multiply"
                />
              ) : (
                <Cpu className="h-10 w-10 text-ink-muted" />
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface-subtle/50 px-4 py-3">
              <div>
                <div className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Mejor precio en {best.store}
                </div>
                <div className="mt-1">
                  <PriceDisplay
                    currency={best.currency}
                    price={group.bestPrice}
                    listPrice={best.list_price}
                    cardPrice={best.card_price}
                    cardName={best.card_name}
                    size="lg"
                  />
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              Comparativa de tiendas ({group.offers.length})
            </div>
            <div className="space-y-1.5">
              {group.offers.map((offer, idx) => {
                const diff = offer.price - group.bestPrice;
                const isBest = idx === 0;
                return (
                  <div
                    key={offer.url}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                      isBest
                        ? "border-brand-border bg-brand-soft/70"
                        : "border-border-subtle bg-surface"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <StoreBadge bestStore={offer.store} variant="inline" />
                        {isBest && group.offers.length > 1 && (
                          <span className="rounded bg-discount-bg px-1.5 py-0.5 text-[10px] font-semibold text-discount">
                            Mejor precio
                          </span>
                        )}
                      </div>
                      {!isBest && diff > 0.5 && (
                        <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                          +{formatPrice(offer.currency, diff)}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <PriceDisplay
                        currency={offer.currency}
                        price={offer.price}
                        listPrice={offer.list_price}
                        cardPrice={offer.card_price}
                        cardName={offer.card_name}
                        size="sm"
                        align="right"
                      />
                      <a
                        href={offer.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-surface px-2.5 text-[11px] font-semibold text-ink transition hover:border-border-strong hover:bg-surface-subtle"
                      >
                        Ver en tienda
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {specEntries.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Especificaciones técnicas
              </div>
              <dl className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-surface px-3.5 text-xs">
                {specEntries.map(([label, val]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-secondary">{label}</dt>
                    <dd className="text-right font-medium text-ink">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        {/* Footer sticky */}
        <div className="flex shrink-0 items-center gap-2 border-t border-border-subtle bg-surface px-5 py-3">
          <a
            href={best.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-hover"
          >
            <span>Ir a la mejor oferta ({best.store})</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
          <Link
            href={`/producto?key=${encodeURIComponent(group.key)}`}
            onClick={() => saveProductGroup(group)}
            className="flex h-10 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-border-strong hover:bg-surface-subtle"
          >
            Ver historial
          </Link>
        </div>
      </div>
    </div>
  );
}

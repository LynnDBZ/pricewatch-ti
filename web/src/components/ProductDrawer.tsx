"use client";

import { ArrowUpRight, X } from "lucide-react";
import { ProductGroup, formatPrice, getSpecEntries } from "@/lib/types";
import { TIER_LABEL } from "@/lib/grouping";

interface ProductDrawerProps {
  group: ProductGroup;
  onClose: () => void;
}

export function ProductDrawer({ group, onClose }: ProductDrawerProps) {
  const specEntries = getSpecEntries(group.primary.specs);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-gray-950/30">
      <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l border-gray-200 bg-white p-6">
        <div>
          <div className="flex items-start justify-between gap-4 border-b border-gray-200 pb-4">
            <div>
              <div className="flex items-center gap-2 font-mono text-[11px] text-gray-500">
                <span className="font-semibold text-gray-900">
                  {group.offers.length} {group.offers.length === 1 ? "tienda" : "tiendas"}
                </span>
                <span>·</span>
                <span>
                  {TIER_LABEL[group.bestTier]} {group.bestScore}%
                </span>
              </div>
              <h3 className="mt-1.5 text-sm font-semibold text-gray-900">{group.primary.name}</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex items-center gap-4">
            {group.primary.image && (
              <img
                src={group.primary.image}
                alt={group.primary.name}
                className="h-20 w-20 rounded-md border border-gray-200 object-contain p-1.5"
              />
            )}
            <div>
              <div className="font-mono text-[11px] text-gray-500">Mejor precio</div>
              <div className="font-mono text-2xl font-semibold text-teal-800 tabular-nums">
                {formatPrice(group.offers[0].currency, group.bestPrice)}
              </div>
            </div>
          </div>

          <div className="mt-6">
            <div className="mb-2 font-mono text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
              Precios por tienda ({group.offers.length})
            </div>
            <div className="divide-y divide-gray-100 rounded-md border border-gray-200">
              {group.offers.map((offer, idx) => (
                <div
                  key={offer.url}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-gray-900">{offer.store}</span>
                      {idx === 0 && group.offers.length > 1 && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-700">
                          Más bajo
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right">
                      {offer.card_price && (
                        <div className="font-mono text-[11px] font-semibold text-rose-700 tabular-nums">
                          {offer.card_name || "Tarjeta"}:{" "}
                          {formatPrice(offer.currency, offer.card_price)}
                        </div>
                      )}
                      <div className="font-mono font-semibold text-gray-900 tabular-nums">
                        {formatPrice(offer.currency, offer.price)}
                      </div>
                      {offer.list_price && (
                        <div className="font-mono text-[10px] text-gray-400 line-through tabular-nums">
                          Antes {formatPrice(offer.currency, offer.list_price)}
                        </div>
                      )}
                    </div>
                    <a
                      href={offer.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-gray-200 px-2 py-1 text-[11px] font-medium text-gray-700 hover:border-teal-600 hover:text-teal-800"
                    >
                      Ir
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {specEntries.length > 0 && (
            <div className="mt-6">
              <div className="mb-2 font-mono text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
                Especificaciones
              </div>
              <dl className="divide-y divide-gray-100 border-y border-gray-200 text-xs">
                {specEntries.map(([label, val]) => (
                  <div key={label} className="flex justify-between gap-4 py-2">
                    <dt className="text-gray-500">{label}</dt>
                    <dd className="text-right font-mono font-medium text-gray-900">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        <div className="mt-6 border-t border-gray-200 pt-4">
          <a
            href={group.offers[0].url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800"
          >
            Abrir mejor oferta ({group.offers[0].store})
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}

"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Cpu } from "lucide-react";
import { API_URL, PricePoint, ProductGroup, formatPrice } from "@/lib/types";
import { PriceChart } from "@/components/PriceChart";

interface StoreHistory {
  store: string;
  name: string;
  url: string;
  currency: string;
  series: PricePoint[];
}

function discountPct(fromPrice: number | null | undefined, toPrice: number): number | null {
  if (!fromPrice || fromPrice <= toPrice) return null;
  return Math.round(((fromPrice - toPrice) / fromPrice) * 100);
}

function ProductDetailInner() {
  const searchParams = useSearchParams();
  const key = searchParams.get("key") || "";
  const [group, setGroup] = useState<ProductGroup | null>(null);
  const [histories, setHistories] = useState<StoreHistory[]>([]);
  const [selectedStoreIdx, setSelectedStoreIdx] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(true);

  useEffect(() => {
    if (!key) {
      setLoadingHistory(false);
      return;
    }
    try {
      const raw =
        localStorage.getItem(`pricewatch:product:${encodeURIComponent(key)}`) ||
        localStorage.getItem(`pricewatch:product:${key}`);
      if (raw) {
        const parsed: ProductGroup = JSON.parse(raw);
        setGroup(parsed);
        const urls = parsed.offers.map((o) => o.url);
        fetch(`${API_URL}/api/products/history`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls }),
        })
          .then((r) => (r.ok ? r.json() : { series: [] }))
          .then((d) => setHistories(d.series || []))
          .catch(() => setHistories([]))
          .finally(() => setLoadingHistory(false));
      } else {
        setLoadingHistory(false);
      }
    } catch {
      setLoadingHistory(false);
    }
  }, [key]);

  if (!group) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-lg border border-gray-200 bg-white p-8 text-center">
          <p className="text-sm font-medium text-gray-900">
            No se encontró la ficha del producto en esta sesión.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al buscador
          </Link>
        </div>
      </div>
    );
  }

  const best = group.offers[0];
  const specs = group.primary.specs;
  const activeHistory = histories[selectedStoreIdx] || null;

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-gray-600 hover:text-teal-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver a PriceWatch PE
          </Link>
          <span className="font-mono text-[11px] text-gray-500">
            {group.offers.length} {group.offers.length === 1 ? "tienda con stock" : "tiendas con stock"}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {/* Resumen principal del producto */}
        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-lg border border-gray-100 bg-white p-3">
              {group.primary.image ? (
                <img
                  src={group.primary.image}
                  alt={group.primary.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <Cpu className="h-12 w-12 text-gray-300" />
              )}
            </div>

            <div className="flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                  {specs?.category || "producto"}
                </span>
                <span className="text-gray-500">Coincidencia {group.bestScore}%</span>
                {specs?.organized_by === "ai" && (
                  <span className="text-teal-700">· Ficha organizada por Gemini</span>
                )}
              </div>

              <h1 className="text-lg font-semibold text-gray-900 sm:text-xl">
                {group.primary.name}
              </h1>

              <div className="flex flex-wrap items-end justify-between gap-4 border-t border-gray-100 pt-3">
                <div className="space-y-0.5">
                  {best.card_price && (
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-700">
                        {best.card_name || "Tarjeta"}
                      </span>
                      <span className="font-mono text-base font-bold text-rose-700 tabular-nums">
                        {formatPrice(best.currency, best.card_price)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-bold text-teal-800 tabular-nums">
                      {formatPrice(best.currency, group.bestPrice)}
                    </span>
                    {discountPct(best.list_price, best.price) && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-700">
                        -{discountPct(best.list_price, best.price)}%
                      </span>
                    )}
                    <span className="font-mono text-xs text-gray-500">en {best.store}</span>
                  </div>
                  {best.list_price && (
                    <div className="font-mono text-xs text-gray-400 line-through tabular-nums">
                      Antes {formatPrice(best.currency, best.list_price)}
                    </div>
                  )}
                </div>

                <a
                  href={best.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Ir a mejor oferta ({best.store})
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Especificaciones técnicas */}
        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="font-mono text-xs font-semibold tracking-wider text-gray-500 uppercase">
            Especificaciones técnicas y características
          </h2>
          {specs ? (
            <dl className="mt-4 grid grid-cols-1 gap-x-8 divide-y divide-gray-100 border-t border-gray-100 text-xs sm:grid-cols-2">
              {[
                ["Categoría", specs.category],
                ["Procesador (CPU)", specs.cpu],
                ["Gráficos (GPU)", specs.gpu],
                ["Memoria RAM", specs.ram],
                ["Almacenamiento", specs.storage],
                ["Pantalla", specs.screen],
                ["Sistema Operativo", specs.os],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-gray-500">{label}</dt>
                  <dd className="text-right font-mono font-medium text-gray-900">
                    {val || "No especificado"}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-3 text-xs text-gray-500">Sin especificaciones extraídas.</p>
          )}

          {(group.primary.matched_specs.length > 0 || group.primary.missing_specs.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-gray-100 pt-3 text-xs">
              {group.primary.matched_specs.map((s) => (
                <span key={s} className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-emerald-700">
                  ✓ {s}
                </span>
              ))}
              {group.primary.missing_specs.map((s) => (
                <span key={s} className="rounded bg-gray-100 px-2 py-0.5 font-mono text-gray-600">
                  Sin coincidir: {s}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Todas las tiendas con stock */}
        <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-mono text-xs font-semibold tracking-wider text-gray-500 uppercase">
              Tiendas con stock ({group.offers.length})
            </h2>
          </div>
          <div className="divide-y divide-gray-100">
            {group.offers.map((offer, idx) => {
              const disc = discountPct(offer.list_price, offer.price);
              return (
                <div
                  key={offer.url}
                  className="flex flex-col justify-between gap-4 px-6 py-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-gray-900">
                        {offer.store}
                      </span>
                      {idx === 0 && group.offers.length > 1 && (
                        <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                          Más bajo
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-gray-500">{offer.name}</p>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-5 sm:justify-end">
                    <div className="text-right">
                      {offer.card_price && (
                        <div className="font-mono text-xs font-semibold text-rose-700 tabular-nums">
                          {offer.card_name || "Tarjeta"}: {formatPrice(offer.currency, offer.card_price)}
                        </div>
                      )}
                      <div className="flex items-center justify-end gap-1.5">
                        {disc && (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                            -{disc}%
                          </span>
                        )}
                        <span className="font-mono text-base font-semibold text-teal-800 tabular-nums">
                          {formatPrice(offer.currency, offer.price)}
                        </span>
                      </div>
                      {offer.list_price && (
                        <div className="font-mono text-[11px] text-gray-400 line-through tabular-nums">
                          Antes {formatPrice(offer.currency, offer.list_price)}
                        </div>
                      )}
                    </div>

                    <a
                      href={offer.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      Comprar
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Historial de precios */}
        <section className="rounded-lg border border-gray-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-mono text-xs font-semibold tracking-wider text-gray-500 uppercase">
              Historial de precios
            </h2>
            {histories.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {histories.map((h, i) => (
                  <button
                    key={h.url}
                    type="button"
                    onClick={() => setSelectedStoreIdx(i)}
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium ${
                      selectedStoreIdx === i
                        ? "bg-teal-700 text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {h.store}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4">
            {loadingHistory ? (
              <p className="text-xs text-gray-500">Cargando historial...</p>
            ) : !activeHistory || activeHistory.series.length === 0 ? (
              <p className="text-xs text-gray-500">
                Aún no hay suficientes días registrados para graficar este producto.
              </p>
            ) : activeHistory.series.length === 1 ? (
              <div className="rounded-md border border-gray-100 bg-gray-50 p-4 text-xs text-gray-600">
                Primer registro guardado hoy ({activeHistory.series[0].day}):{" "}
                <strong className="font-mono text-gray-900">
                  {formatPrice(activeHistory.currency, activeHistory.series[0].price)}
                </strong>{" "}
                en <strong>{activeHistory.store}</strong>. Vuelve a consultar en próximos días para
                ver la curva de evolución.
              </div>
            ) : (
              <PriceChart series={activeHistory.series} currency={activeHistory.currency} />
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default function ProductoPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-12 text-xs text-gray-500">
          Cargando ficha del producto...
        </div>
      }
    >
      <ProductDetailInner />
    </Suspense>
  );
}

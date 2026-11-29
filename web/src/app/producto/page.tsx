"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Cpu } from "lucide-react";
import {
  API_URL,
  PricePoint,
  ProductGroup,
  formatPrice,
  getSpecEntries,
  getSpecSummaryLine,
} from "@/lib/types";
import { PriceChart } from "@/components/PriceChart";
import { PriceDisplay } from "@/components/PriceDisplay";
import { StoreBadge } from "@/components/StoreBadge";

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

function normalizeTitle(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function capitalizeLabel(raw: string): string {
  const clean = raw.trim();
  if (!clean) return "Producto";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function sortHistoriesByOffers(
  seriesList: StoreHistory[],
  offers: ProductGroup["offers"]
): StoreHistory[] {
  const urlRank = new Map(offers.map((o, i) => [o.url, i]));
  const storeRank = new Map<string, number>();
  for (let i = 0; i < offers.length; i += 1) {
    if (!storeRank.has(offers[i].store)) {
      storeRank.set(offers[i].store, i);
    }
  }
  return [...seriesList].sort((a, b) => {
    const ra = urlRank.get(a.url) ?? storeRank.get(a.store) ?? 999;
    const rb = urlRank.get(b.url) ?? storeRank.get(b.store) ?? 999;
    return ra - rb;
  });
}

function ProductDetailInner() {
  const searchParams = useSearchParams();
  const key = searchParams.get("key") || "";
  const [group, setGroup] = useState<ProductGroup | null>(null);
  const [histories, setHistories] = useState<StoreHistory[]>([]);
  const [selectedStoreIdx, setSelectedStoreIdx] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [backHref, setBackHref] = useState("/");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("pricewatch:lastSearch");
      if (raw) {
        const parsed = JSON.parse(raw) as { q?: string; cat?: string };
        if (parsed.q && parsed.q.trim().length >= 2) {
          const params = new URLSearchParams({ q: parsed.q.trim() });
          if (parsed.cat && parsed.cat !== "all") params.set("cat", parsed.cat);
          setBackHref(`/?${params.toString()}`);
        }
      }
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
  }, []);

  useEffect(() => {
    if (!key) {
      setLoadingHistory(false);
      return;
    }

    let cancelled = false;

    const loadHistoryForGroup = async (parsed: ProductGroup) => {
      if (cancelled) return;
      setGroup(parsed);
      setSelectedStoreIdx(0);
      try {
        const urls = parsed.offers.map((o) => o.url);
        const r = await fetch(`${API_URL}/api/products/history`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls }),
        });
        const d = r.ok ? await r.json() : { series: [] };
        if (!cancelled) {
          const ordered = sortHistoriesByOffers(d.series || [], parsed.offers);
          setHistories(ordered);
          setSelectedStoreIdx(0);
        }
      } catch {
        if (!cancelled) setHistories([]);
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    };

    const load = async () => {
      try {
        const raw =
          localStorage.getItem(`pricewatch:product:${encodeURIComponent(key)}`) ||
          localStorage.getItem(`pricewatch:product:${key}`);
        if (raw) {
          await loadHistoryForGroup(JSON.parse(raw));
          return;
        }
      } catch {
        // Ignorar fallo de lectura en localStorage y usar respaldo del servidor
      }

      try {
        const res = await fetch(
          `${API_URL}/api/products/snapshot?key=${encodeURIComponent(key)}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.group) {
            await loadHistoryForGroup(data.group as ProductGroup);
            return;
          }
        }
      } catch {
        // Sin snapshot en el servidor
      }
      if (!cancelled) setLoadingHistory(false);
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!group) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-border-subtle bg-surface p-8 text-center shadow-card">
          <p className="text-sm font-semibold text-ink">
            No se encontró la ficha del producto en esta sesión.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-hover"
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
  const specEntries = getSpecEntries(specs);
  const specSummary = getSpecSummaryLine(specs);
  const activeHistory = histories[selectedStoreIdx] || null;
  const bestDisc = discountPct(best.list_price, best.price);
  const hasAnyCard = group.offers.some((o) => o.card_price != null);
  const primaryNorm = normalizeTitle(group.primary.name);
  const priceGap = Math.max(0, group.maxPrice - group.bestPrice);
  const rawBrand = specs?.attributes?.Marca || specs?.attributes?.marca;
  const cleanBrand =
    rawBrand && !/^(gen[eé]rico|sin marca|no especifica)$/i.test(rawBrand.trim())
      ? rawBrand.trim()
      : null;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 h-14 border-b border-border-subtle bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary transition hover:text-brand"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Volver a búsqueda</span>
            </Link>
            <span className="hidden h-4 w-px bg-border-subtle sm:inline-block" />
            <Link
              href="/"
              className="hidden items-baseline gap-1 text-sm font-bold tracking-tight text-ink sm:inline-flex"
            >
              PriceWatch
              <span className="align-super text-[9px] font-bold text-brand">PE</span>
            </Link>
          </div>

          <span className="text-xs font-medium text-ink-secondary tabular-nums">
            {group.offers.length}{" "}
            {group.offers.length === 1 ? "tienda disponible" : "tiendas disponibles"}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Columna izquierda: Escenario visual + resumen rápido */}
          <div className="space-y-3 lg:sticky lg:top-20 lg:col-span-5">
            <div className="flex aspect-square max-h-[400px] w-full items-center justify-center rounded-2xl border border-border-subtle bg-surface p-6 shadow-card">
              {group.primary.image ? (
                <img
                  src={group.primary.image}
                  alt={group.primary.name}
                  className="max-h-full max-w-full object-contain mix-blend-multiply"
                />
              ) : (
                <Cpu className="h-14 w-14 text-ink-muted" />
              )}
            </div>

            <div className="space-y-2.5 rounded-2xl border border-border-subtle bg-surface p-4 shadow-card">
              {group.offers.length > 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="text-ink-secondary">
                    Mín.{" "}
                    <strong className="font-semibold text-ink">
                      {formatPrice(best.currency, group.bestPrice)}
                    </strong>
                  </span>
                  <span className="text-border-strong">—</span>
                  <span className="text-ink-secondary">
                    Máx.{" "}
                    <strong className="font-semibold text-ink">
                      {formatPrice(best.currency, group.maxPrice)}
                    </strong>
                  </span>
                  <span className="text-border-strong">·</span>
                  <span className="font-semibold text-discount">
                    Brecha {formatPrice(best.currency, priceGap)}
                  </span>
                </div>
              ) : (
                <div className="text-xs font-medium text-ink-secondary">
                  1 oferta monitoreada actualmente en {best.store}
                </div>
              )}

              {specSummary && (
                <div className="border-t border-border-subtle pt-2.5 text-xs text-ink-secondary">
                  {specSummary}
                </div>
              )}
            </div>
          </div>

          {/* Columna derecha: Detalles, oferta ganadora, tabla, gráfico y specs */}
          <div className="space-y-5 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-secondary">
                <span className="font-semibold text-brand">
                  {capitalizeLabel(specs?.category || "Producto")}
                </span>
                {cleanBrand && (
                  <>
                    <span className="text-border-strong">·</span>
                    <span className="font-medium text-ink-secondary">{cleanBrand}</span>
                  </>
                )}
              </div>
              <h1 className="mt-1.5 text-xl font-bold tracking-tight text-balance text-ink sm:text-2xl">
                {group.primary.name}
              </h1>
            </div>

            {/* Mejor oferta actual */}
            <section className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                    <span>Mejor oferta actual · {best.store}</span>
                    {bestDisc && (
                      <span className="rounded bg-discount-bg px-1.5 py-0.5 text-[11px] font-bold text-discount tabular-nums">
                        -{bestDisc}%
                      </span>
                    )}
                  </div>
                  <PriceDisplay
                    currency={best.currency}
                    price={group.bestPrice}
                    listPrice={best.list_price}
                    cardPrice={best.card_price}
                    cardName={best.card_name}
                    size="xl"
                    showSavings
                  />
                </div>

                <a
                  href={best.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand px-5 text-xs font-semibold whitespace-nowrap text-white transition hover:bg-brand-hover"
                >
                  <span>Comprar en {best.store}</span>
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </div>
            </section>

            {/* Comparativa por tienda */}
            <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-card">
              <div className="border-b border-border-subtle px-5 py-3.5">
                <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  Comparativa por tienda ({group.offers.length})
                </h2>
              </div>
              <div className="overflow-x-auto pw-scroll">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border-subtle bg-surface-subtle/80 text-[11px] font-semibold tracking-wider text-ink-secondary uppercase">
                    <tr>
                      <th className="px-4 py-2.5">Tienda</th>
                      <th className="px-4 py-2.5 text-right">Precio Online</th>
                      <th className="px-4 py-2.5 text-right">
                        {hasAnyCard ? "Precio Tarjeta" : "Vs. mínimo"}
                      </th>
                      <th className="px-4 py-2.5 text-right">Enlace</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {group.offers.map((offer, idx) => {
                      const disc = discountPct(offer.list_price, offer.price);
                      const isWinner = idx === 0;
                      const diff = offer.price - group.bestPrice;
                      const diffPct =
                        group.bestPrice > 0 ? Math.round((diff / group.bestPrice) * 100) : 0;
                      const sameTitle = normalizeTitle(offer.name) === primaryNorm;
                      const saving =
                        offer.list_price && offer.list_price > offer.price
                          ? offer.list_price - offer.price
                          : 0;

                      return (
                        <tr
                          key={offer.url}
                          className={isWinner ? "bg-brand-soft/45" : "hover:bg-surface-subtle/50"}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <StoreBadge bestStore={offer.store} variant="inline" />
                              {isWinner && group.offers.length > 1 && (
                                <span className="rounded bg-discount-bg px-1.5 py-0.5 text-[10px] font-semibold text-discount">
                                  Más bajo
                                </span>
                              )}
                            </div>
                            {!sameTitle ? (
                              <div className="mt-1 max-w-xs truncate text-[11px] text-ink-muted">
                                {offer.name}
                              </div>
                            ) : saving > 0.5 ? (
                              <div className="mt-1 text-[11px] font-medium text-discount tabular-nums">
                                Ahorras {formatPrice(offer.currency, saving)}
                              </div>
                            ) : (
                              <div className="mt-1 text-[11px] text-ink-muted">Actualizado hoy</div>
                            )}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            <div className="font-semibold text-ink">
                              {formatPrice(offer.currency, offer.price)}
                            </div>
                            {offer.list_price && offer.list_price > offer.price && (
                              <div className="mt-0.5 flex items-center justify-end gap-1.5 text-xs tabular-nums">
                                <span className="text-ink-muted line-through">
                                  {formatPrice(offer.currency, offer.list_price)}
                                </span>
                                {disc && (
                                  <span className="font-semibold text-discount">-{disc}%</span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 text-right tabular-nums">
                            {hasAnyCard ? (
                              offer.card_price ? (
                                <span className="font-semibold text-card-deal">
                                  {offer.card_name || "Tarjeta"}:{" "}
                                  {formatPrice(offer.currency, offer.card_price)}
                                </span>
                              ) : (
                                <span className="text-ink-muted">—</span>
                              )
                            ) : isWinner ? (
                              <span className="text-xs font-semibold text-discount">
                                Mejor precio
                              </span>
                            ) : diff <= 0.5 ? (
                              <span className="text-xs text-ink-muted">Igual al mínimo</span>
                            ) : (
                              <span className="text-xs font-medium text-ink-muted tabular-nums">
                                +{formatPrice(offer.currency, diff)}
                                {diffPct > 0 ? ` (+${diffPct}%)` : ""}
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3 text-right">
                            <a
                              href={offer.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition ${
                                isWinner
                                  ? "bg-brand text-white hover:bg-brand-hover"
                                  : "border border-border-subtle bg-surface text-ink hover:border-border-strong hover:bg-surface-subtle"
                              }`}
                            >
                              Comprar
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Histórico de precios */}
            <section className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  Histórico de precios
                </h2>
                {histories.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {histories.map((h, i) => (
                      <button
                        key={h.url}
                        type="button"
                        onClick={() => setSelectedStoreIdx(i)}
                        className={`h-7 rounded-lg px-2.5 text-xs font-semibold transition ${
                          selectedStoreIdx === i
                            ? "bg-brand text-white"
                            : "bg-surface-subtle text-ink-secondary hover:bg-surface-hover hover:text-ink"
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
                  <p className="text-xs text-ink-secondary">Cargando historial...</p>
                ) : !activeHistory || activeHistory.series.length === 0 ? (
                  <p className="text-xs text-ink-secondary">
                    Aún no hay suficientes días registrados para graficar este producto.
                  </p>
                ) : activeHistory.series.length === 1 ? (
                  <div className="rounded-xl bg-surface-subtle px-4 py-3 text-xs text-ink-secondary">
                    Primer registro guardado hoy ({activeHistory.series[0].day}):{" "}
                    <strong className="font-semibold text-ink tabular-nums">
                      {formatPrice(activeHistory.currency, activeHistory.series[0].price)}
                    </strong>{" "}
                    en <strong className="text-ink">{activeHistory.store}</strong>. Vuelve a
                    consultar en próximos días para ver la curva de evolución.
                  </div>
                ) : (
                  <PriceChart series={activeHistory.series} currency={activeHistory.currency} />
                )}
              </div>
            </section>

            {/* Especificaciones técnicas */}
            <section className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-card">
              <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                Ficha técnica y especificaciones
              </h2>
              {specEntries.length === 0 ? (
                <p className="mt-3 text-xs text-ink-secondary">Sin especificaciones extraídas.</p>
              ) : (
                <dl className="mt-3 grid grid-cols-1 gap-x-8 divide-y divide-border-subtle border-t border-border-subtle text-xs sm:grid-cols-2">
                  {specEntries.map(([label, val]) => (
                    <div key={label} className="flex justify-between gap-4 py-2.5">
                      <dt className="text-ink-secondary">{label}</dt>
                      <dd className="text-right font-medium text-ink">{val}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function ProductoPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] px-4 py-12 text-xs text-ink-secondary">
          Cargando ficha del producto...
        </div>
      }
    >
      <ProductDetailInner />
    </Suspense>
  );
}

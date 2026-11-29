"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Cpu, Sparkles, TrendingDown } from "lucide-react";
import { CatalogItem, DropItem, ProductGroup, formatPrice } from "@/lib/types";
import { saveProductGroup } from "@/lib/grouping";
import { StoreBadge } from "./StoreBadge";

export interface HeroShowcaseItem {
  key: string;
  name: string;
  store: string;
  url: string;
  image: string | null;
  currency: string;
  priceNow: number;
  priceBefore: number | null;
  changePct: number | null;
  savingAmount: number | null;
  series: { day: string; price: number }[];
  altOffers: { store: string; price: number }[];
}

interface Hero3DPriceStageProps {
  items: HeroShowcaseItem[];
}

function buildGroupFromShowcase(item: HeroShowcaseItem): ProductGroup {
  const primaryOffer = {
    store: item.store,
    name: item.name,
    url: item.url,
    price: item.priceNow,
    list_price: item.priceBefore,
    currency: item.currency,
    image: item.image,
    score: 100,
    match_tier: "exact" as const,
    matched_specs: [],
    missing_specs: [],
  };
  return {
    key: item.key,
    primary: primaryOffer,
    offers: [primaryOffer],
    bestPrice: item.priceNow,
    maxPrice: item.priceBefore && item.priceBefore > item.priceNow ? item.priceBefore : item.priceNow,
    bestScore: 100,
    bestTier: "exact",
  };
}

function MiniSparkline({ series }: { series: { day: string; price: number }[] }) {
  const pts =
    series.length >= 2
      ? series
      : [
          { day: "d1", price: 100 },
          { day: "d2", price: 96 },
          { day: "d3", price: 92 },
          { day: "d4", price: 82 },
        ];
  const vals = pts.map((p) => p.price);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = hi - lo || 1;
  const w = 160;
  const h = 34;
  const poly = pts
    .map((p, i) => {
      const x = 4 + (i * (w - 8)) / (pts.length - 1);
      const y = h - 5 - ((p.price - lo) / span) * (h - 10);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-32 shrink-0 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke="#047857"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={poly}
      />
    </svg>
  );
}

export function Hero3DPriceStage({ items }: Hero3DPriceStageProps) {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, hovering: false });

  useEffect(() => {
    if (items.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % items.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [items.length]);

  const current = items[activeIdx % Math.max(items.length, 1)];
  if (!current) return null;

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-py * 12).toFixed(2)),
      ry: Number((px * 16).toFixed(2)),
      hovering: true,
    });
  };

  const resetTilt = () => setTilt({ rx: 0, ry: 0, hovering: false });

  const openShowcaseProduct = () => {
    const grp = buildGroupFromShowcase(current);
    saveProductGroup(grp);
    router.push(`/producto?key=${encodeURIComponent(grp.key)}`);
  };

  const discPct =
    current.changePct && current.changePct < 0
      ? Math.round(Math.abs(current.changePct))
      : current.priceBefore && current.priceBefore > current.priceNow
        ? Math.round(((current.priceBefore - current.priceNow) / current.priceBefore) * 100)
        : null;

  const saving =
    current.savingAmount && current.savingAmount > 0
      ? current.savingAmount
      : current.priceBefore && current.priceBefore > current.priceNow
        ? current.priceBefore - current.priceNow
        : null;

  return (
    <div className="relative mx-auto w-full max-w-[440px] py-3">
      <div
        ref={stageRef}
        onMouseMove={handleMove}
        onMouseLeave={resetTilt}
        style={{ perspective: "1100px" }}
        className="relative"
      >
        <div
          onClick={openShowcaseProduct}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openShowcaseProduct();
            }
          }}
          style={{
            transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            transition: "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
            transformStyle: "preserve-3d",
          }}
          className="relative cursor-pointer rounded-2xl border border-border-subtle bg-surface p-4 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.16)]"
        >
          {/* Plano flotante superior derecho (Z: 42px) */}
          {discPct && discPct > 0 && (
            <div
              style={{ transform: "translateZ(42px)" }}
              className="pointer-events-none absolute -top-3.5 -right-2 z-20 flex items-center gap-1.5 rounded-xl bg-discount px-3 py-1.5 text-xs font-bold text-white shadow-lg tabular-nums"
            >
              <TrendingDown className="h-3.5 w-3.5" />
              <span>-{discPct}%</span>
              {saving && saving > 1 && (
                <span className="font-medium text-emerald-100">
                  · Ahorras {formatPrice(current.currency, saving)}
                </span>
              )}
            </div>
          )}

          {/* Plano base: producto real + comparativa + sparkline */}
          <div style={{ transform: "translateZ(12px)" }} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <StoreBadge bestStore={current.store} variant="inline" />
              <span className="text-[11px] font-medium text-ink-muted">Oferta destacada hoy</span>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-surface-subtle p-2">
                {current.image ? (
                  <img
                    src={current.image}
                    alt={current.name}
                    className="max-h-full max-w-full object-contain mix-blend-multiply"
                  />
                ) : (
                  <Cpu className="h-8 w-8 text-ink-muted" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="line-clamp-2 text-[13.5px] leading-snug font-semibold text-ink">
                  {current.name}
                </h3>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="text-xl font-bold tracking-tight text-ink tabular-nums">
                    {formatPrice(current.currency, current.priceNow)}
                  </span>
                  {current.priceBefore && current.priceBefore > current.priceNow && (
                    <span className="text-xs text-ink-muted line-through tabular-nums">
                      {formatPrice(current.currency, current.priceBefore)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {current.altOffers.length > 0 && (
              <div className="divide-y divide-border-subtle/70 rounded-xl border border-border-subtle bg-surface-subtle/40 px-3 text-xs">
                {current.altOffers.map((row, idx) => (
                  <div
                    key={`${row.store}-${idx}`}
                    className="flex items-center justify-between py-1.5 tabular-nums"
                  >
                    <span className={idx === 0 ? "font-semibold text-ink" : "text-ink-secondary"}>
                      {row.store}
                    </span>
                    <span
                      className={
                        idx === 0 ? "font-bold text-discount" : "font-medium text-ink-secondary"
                      }
                    >
                      {formatPrice(current.currency, row.price)}
                      {idx === 0 ? " ✓" : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-medium text-ink-secondary">
                Evolución reciente
              </span>
              <MiniSparkline series={current.series} />
            </div>
          </div>

          {/* Plano flotante inferior izquierdo (Z: 32px) */}
          <div
            style={{ transform: "translateZ(32px)" }}
            className="pointer-events-none mt-2 -mb-6 -ml-1 inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-ink px-3 py-1.5 text-[11px] font-medium text-white shadow-lg"
          >
            <Sparkles className="h-3 w-3 text-teal-300" />
            <span>
              Mejor opción: <strong>{current.store}</strong>
              {saving && saving > 1 ? ` (-${formatPrice(current.currency, saving)})` : ""}
            </span>
          </div>
        </div>
      </div>

      {items.length > 1 && (
        <div className="mt-6 flex items-center justify-center gap-1.5">
          {items.map((it, idx) => (
            <button
              key={it.key}
              type="button"
              onClick={() => setActiveIdx(idx)}
              aria-label={`Ver oferta ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIdx ? "w-5 bg-brand" : "w-1.5 bg-border-strong hover:bg-ink-muted"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function buildHeroShowcaseItems(
  drops: DropItem[],
  catalog: CatalogItem[]
): HeroShowcaseItem[] {
  const byUrl = new Map(catalog.map((c) => [c.url, c]));
  const result: HeroShowcaseItem[] = [];

  for (const d of drops) {
    const cat = byUrl.get(d.url);
    if (!cat?.image) continue;
    result.push({
      key: `drop:${cat.id}`,
      name: d.name,
      store: d.store,
      url: d.url,
      image: cat.image,
      currency: d.currency,
      priceNow: d.price_now,
      priceBefore: d.price_before,
      changePct: d.change_pct,
      savingAmount: d.saving_amount,
      series: cat.series || [],
      altOffers: [{ store: d.store, price: d.price_now }],
    });
    if (result.length >= 4) return result;
  }

  for (const c of catalog) {
    if (!c.image || result.some((r) => r.url === c.url)) continue;
    const prev =
      c.series && c.series.length > 1 ? Math.max(...c.series.map((p) => p.price)) : null;
    result.push({
      key: `cat:${c.id}`,
      name: c.name,
      store: c.store,
      url: c.url,
      image: c.image,
      currency: c.currency,
      priceNow: c.latest_price,
      priceBefore: prev && prev > c.latest_price ? prev : null,
      changePct: c.change_pct < 0 ? c.change_pct : null,
      savingAmount: prev && prev > c.latest_price ? prev - c.latest_price : null,
      series: c.series || [],
      altOffers: [{ store: c.store, price: c.latest_price }],
    });
    if (result.length >= 4) break;
  }

  return result;
}

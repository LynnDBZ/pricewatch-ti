"use client";

export interface StoreBrandMeta {
  abbr: string;
  bg: string;
  text?: string;
}

export const STORE_BRAND: Record<string, StoreBrandMeta> = {
  Falabella: { abbr: "F", bg: "bg-[#65a30d]" },
  Ripley: { abbr: "R", bg: "bg-[#6d28d9]" },
  Promart: { abbr: "P", bg: "bg-[#ea580c]" },
  Oechsle: { abbr: "O", bg: "bg-[#e11d48]" },
  PlazaVea: { abbr: "PV", bg: "bg-[#dc2626]" },
  Metro: { abbr: "M", bg: "bg-[#eab308]", text: "text-slate-950" },
  Wong: { abbr: "W", bg: "bg-[#991b1b]" },
  Coolbox: { abbr: "CB", bg: "bg-[#0284c7]" },
};

export function getStoreBrand(store: string): StoreBrandMeta {
  if (STORE_BRAND[store]) return STORE_BRAND[store];
  const low = store.toLowerCase();
  for (const [key, meta] of Object.entries(STORE_BRAND)) {
    if (low.includes(key.toLowerCase())) return meta;
  }
  const clean = store.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "TI";
  return { abbr: clean, bg: "bg-slate-600" };
}

interface StoreBadgeProps {
  bestStore: string;
  stores?: string[];
  variant?: "overlay" | "inline";
}

export function StoreBadge({ bestStore, stores, variant = "overlay" }: StoreBadgeProps) {
  const uniqueStores = Array.from(new Set(stores && stores.length > 0 ? stores : [bestStore]));
  const ordered = [bestStore, ...uniqueStores.filter((s) => s !== bestStore)];

  if (ordered.length > 1) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 ${
          variant === "overlay"
            ? "bg-ink text-white shadow-xs"
            : "bg-ink text-white"
        }`}
      >
        <span className="flex -space-x-1">
          {ordered.slice(0, 3).map((s) => {
            const b = getStoreBrand(s);
            return (
              <span
                key={s}
                className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] text-[8px] font-bold ring-1 ring-ink ${b.bg} ${b.text ?? "text-white"}`}
              >
                {b.abbr}
              </span>
            );
          })}
        </span>
        <span className="text-[11px] font-semibold tabular-nums">
          {bestStore} +{ordered.length - 1}
        </span>
      </span>
    );
  }

  const brand = getStoreBrand(bestStore);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 ${
        variant === "overlay"
          ? "border border-black/5 bg-white/95 shadow-xs backdrop-blur-xs"
          : "border border-border-subtle bg-surface"
      }`}
    >
      <span
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] text-[9px] font-bold ${brand.bg} ${brand.text ?? "text-white"}`}
      >
        {brand.abbr}
      </span>
      <span className="text-[11px] font-semibold text-ink">{bestStore}</span>
    </span>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Info, Loader2 } from "lucide-react";
import { ParsedQueryInfo, StoreStat, formatPrice } from "@/lib/types";

interface StoreTelemetryPopoverProps {
  parsed: ParsedQueryInfo | null;
  storeStats: StoreStat[];
  pendingStores: string[];
  fromCache: boolean;
  loading: boolean;
  avgPrice?: { currency: string; value: number } | null;
}

export function StoreTelemetryPopover({
  parsed,
  storeStats,
  pendingStores,
  fromCache,
  loading,
  avgPrice,
}: StoreTelemetryPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const totalStores = storeStats.length + pendingStores.length;
  const storesWithHits = storeStats.filter((s) => !s.error && s.count > 0).length;
  const maxElapsed = storeStats.reduce((m, s) => Math.max(m, s.elapsed_ms || 0), 0);

  const sortedStats = [...storeStats].sort((a, b) => {
    const aHas = !a.error && a.count > 0 ? 1 : 0;
    const bHas = !b.error && b.count > 0 ? 1 : 0;
    if (bHas !== aHas) return bHas - aHas;
    if (b.count !== a.count) return b.count - a.count;
    return a.elapsed_ms - b.elapsed_ms;
  });

  if (!parsed && !loading && totalStores === 0) return null;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        className="inline-flex h-7 items-center gap-1.5 rounded-md bg-surface-subtle px-2 font-mono text-[11px] text-ink-secondary tabular-nums transition hover:bg-surface-hover hover:text-ink"
      >
        {loading && pendingStores.length > 0 ? (
          <>
            <Loader2 className="h-3 w-3 animate-spin text-brand" />
            <span>
              Consultando {storeStats.length}/{totalStores}...
            </span>
          </>
        ) : (
          <>
            <Info className="h-3 w-3 text-ink-muted" />
            <span>
              {storesWithHits}/{totalStores || storeStats.length} tiendas
              {maxElapsed > 0 ? ` · ${maxElapsed}ms` : ""}
            </span>
            {fromCache && (
              <span className="hidden rounded bg-discount-bg px-1 py-0.5 text-[10px] font-semibold text-discount sm:inline">
                caché
              </span>
            )}
          </>
        )}
        <ChevronDown className="h-3 w-3 text-ink-muted" />
      </button>

      {open && (
        <div
          style={{ boxShadow: "var(--shadow-popover)" }}
          className="absolute top-full left-0 z-40 mt-2 w-72 rounded-xl border border-border-subtle bg-surface p-3 sm:w-80"
        >
          {parsed && (
            <div className="mb-2.5 border-b border-border-subtle pb-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Núcleo interpretado
                </span>
                {fromCache && (
                  <span className="rounded bg-discount-bg px-1.5 py-0.5 text-[10px] font-semibold text-discount">
                    Caché del día
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs font-semibold text-ink">{parsed.core_query}</div>
              {parsed.specs.length > 0 && (
                <div className="mt-0.5 font-mono text-[11px] text-ink-secondary">
                  {parsed.specs.join(" · ")}
                </div>
              )}
              {avgPrice && (
                <div className="mt-1.5 text-[11px] text-ink-secondary tabular-nums">
                  Precio promedio:{" "}
                  <strong className="font-semibold text-ink">
                    {formatPrice(avgPrice.currency, avgPrice.value)}
                  </strong>
                </div>
              )}
            </div>
          )}

          <div className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Cobertura por tienda
          </div>

          <ul className="mt-1.5 max-h-60 divide-y divide-border-subtle/70 overflow-y-auto pw-scroll text-xs">
            {sortedStats.map((st) => {
              const empty = !st.error && st.count === 0;
              return (
                <li
                  key={st.store}
                  className={`flex items-center justify-between py-1.5 ${
                    empty || st.error ? "text-ink-muted" : "text-ink"
                  }`}
                >
                  <span className="font-medium">{st.store}</span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {st.error ? (
                      <span className="text-card-deal">error</span>
                    ) : (
                      <>
                        <strong>{st.count}</strong> · {st.elapsed_ms}ms
                      </>
                    )}
                  </span>
                </li>
              );
            })}
            {pendingStores.map((st) => (
              <li
                key={`pending-${st}`}
                className="flex items-center justify-between py-1.5 text-ink-muted"
              >
                <span>{st}</span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  buscando
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

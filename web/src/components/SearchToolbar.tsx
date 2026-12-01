"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutGrid, List, SlidersHorizontal, Sparkles } from "lucide-react";
import { MatchTier, ParsedQueryInfo, StoreStat, formatPrice } from "@/lib/types";
import { CategorySidebar } from "./CategorySidebar";
import { StoreTelemetryPopover } from "./StoreTelemetryPopover";

interface SearchToolbarProps {
  totalModels: number;
  totalOffers: number;
  minPrice: { currency: string; value: number; store: string } | null;
  avgPrice: { currency: string; value: number } | null;
  parsed: ParsedQueryInfo | null;
  storeStats: StoreStat[];
  pendingStores: string[];
  fromCache: boolean;
  loading: boolean;
  tierFilter: "all" | MatchTier;
  onTierFilterChange: (v: "all" | MatchTier) => void;
  storeFilter: string;
  onStoreFilterChange: (v: string) => void;
  availableStores: string[];
  sortBy: "relevance" | "price_asc";
  onSortByChange: (v: "relevance" | "price_asc") => void;
  viewMode: "list" | "grid";
  onViewModeChange: (v: "list" | "grid") => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  hasProducts: boolean;
  deptCounts: Record<string, number>;
  localDeptFilter: string;
  searchedCategory: string;
  onSelectLocalDept: (catId: string) => void;
  onChangeSearchCategory: (catId: string) => void;
}

export function SearchToolbar({
  totalModels,
  totalOffers,
  minPrice,
  avgPrice,
  parsed,
  storeStats,
  pendingStores,
  fromCache,
  loading,
  tierFilter,
  onTierFilterChange,
  storeFilter,
  onStoreFilterChange,
  availableStores,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
  chatOpen,
  onToggleChat,
  hasProducts,
  deptCounts,
  localDeptFilter,
  searchedCategory,
  onSelectLocalDept,
  onChangeSearchCategory,
}: SearchToolbarProps) {
  const [catPopoverOpen, setCatPopoverOpen] = useState(false);
  const catBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (catBtnRef.current && !catBtnRef.current.contains(e.target as Node)) {
        setCatPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCatPopoverOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const selectClass =
    "h-8 rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-medium text-ink transition hover:border-border-strong focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none";

  return (
    <div className="relative overflow-visible rounded-xl border border-border-subtle bg-surface px-3.5 py-2 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {hasProducts && (
            <div
              ref={catBtnRef}
              className={`relative ${chatOpen ? "2xl:hidden" : "lg:hidden"}`}
            >
              <button
                type="button"
                onClick={() => setCatPopoverOpen((p) => !p)}
                aria-expanded={catPopoverOpen}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 text-xs font-medium whitespace-nowrap text-ink transition hover:border-border-strong hover:bg-surface-subtle"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-ink-secondary" />
                <span>Categorías</span>
                <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary tabular-nums">
                  {deptCounts[localDeptFilter] ?? deptCounts.all ?? totalModels}
                </span>
              </button>

              {catPopoverOpen && (
                <div
                  style={{ boxShadow: "var(--shadow-popover)" }}
                  className="absolute top-full left-0 z-40 mt-2 w-64 rounded-xl border border-border-subtle bg-surface p-2"
                >
                  <CategorySidebar
                    variant="popover"
                    deptCounts={deptCounts}
                    localDeptFilter={localDeptFilter}
                    searchedCategory={searchedCategory}
                    onSelectLocal={(id) => {
                      onSelectLocalDept(id);
                      setCatPopoverOpen(false);
                    }}
                    onChangeSearchCategory={(id) => {
                      onChangeSearchCategory(id);
                      setCatPopoverOpen(false);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {hasProducts ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-secondary">
              <span>
                <strong className="font-semibold text-ink tabular-nums">{totalModels}</strong> modelos{" "}
                <span className="text-ink-muted tabular-nums">({totalOffers} ofertas)</span>
              </span>
              {minPrice && (
                <>
                  <span className="text-border-strong">·</span>
                  <span>
                    Mín{" "}
                    <strong className="font-semibold text-ink tabular-nums">
                      {formatPrice(minPrice.currency, minPrice.value)}
                    </strong>{" "}
                    <span className="text-ink-muted">({minPrice.store})</span>
                  </span>
                </>
              )}
              {avgPrice && (
                <span className="hidden text-ink-secondary 2xl:inline">
                  <span className="mr-2 text-border-strong">·</span>
                  Prom{" "}
                  <span className="font-medium text-ink tabular-nums">
                    {formatPrice(avgPrice.currency, avgPrice.value)}
                  </span>
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs font-medium text-ink-secondary">
              Consultando catálogo en vivo...
            </span>
          )}

          <StoreTelemetryPopover
            parsed={parsed}
            storeStats={storeStats}
            pendingStores={pendingStores}
            fromCache={fromCache}
            loading={loading}
            avgPrice={avgPrice}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar por coincidencia"
            value={tierFilter}
            onChange={(e) => onTierFilterChange(e.target.value as "all" | MatchTier)}
            className={selectClass}
          >
            <option value="all">Coincidencia: Todas</option>
            <option value="exact">Solo exactas</option>
            <option value="similar">Solo similares</option>
            <option value="related">Relacionadas</option>
          </select>

          <select
            aria-label="Filtrar por tienda"
            value={storeFilter}
            onChange={(e) => onStoreFilterChange(e.target.value)}
            className={selectClass}
          >
            <option value="all">Tienda: Todas</option>
            {availableStores.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Ordenar resultados"
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value as "relevance" | "price_asc")}
            className={selectClass}
          >
            <option value="relevance">Orden: Relevancia</option>
            <option value="price_asc">Orden: Menor precio</option>
          </select>

          <div className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-surface-subtle p-0.5">
            <button
              type="button"
              onClick={() => onViewModeChange("list")}
              title="Vista lista"
              aria-label="Vista lista"
              className={`rounded-md p-1.5 transition ${
                viewMode === "list"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("grid")}
              title="Vista grilla"
              aria-label="Vista grilla"
              className={`rounded-md p-1.5 transition ${
                viewMode === "grid"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleChat}
            aria-pressed={chatOpen}
            disabled={!hasProducts && !chatOpen}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50 ${
              chatOpen
                ? "border border-brand-border bg-brand-soft text-brand hover:bg-teal-100/70"
                : "bg-ink text-white hover:bg-slate-800"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Asistente IA</span>
          </button>
        </div>
      </div>

      {loading && (
        <div className="absolute right-3 bottom-0 left-3 h-0.5 overflow-hidden rounded-full bg-brand/15">
          <div className="pw-progress-bar h-full w-2/5 rounded-full bg-brand" />
        </div>
      )}
    </div>
  );
}

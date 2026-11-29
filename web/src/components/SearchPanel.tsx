"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Store, TrendingUp } from "lucide-react";
import {
  API_URL,
  LiveMatchItem,
  MatchTier,
  ParsedQueryInfo,
  RETAIL_CATEGORIES,
  StoreStat,
  getSpecSummaryLine,
  inferItemDepartment,
} from "@/lib/types";
import { groupProducts } from "@/lib/grouping";
import { CategorySidebar } from "./CategorySidebar";
import { ProductGridCard, ProductListRow } from "./ProductCards";
import { ProductCardSkeleton } from "./ProductCardSkeleton";
import { ProductDrawer } from "./ProductDrawer";
import { SearchAutocomplete } from "./SearchAutocomplete";
import { SearchChatSidebar } from "./SearchChatSidebar";
import { SearchToolbar } from "./SearchToolbar";

interface SearchPanelProps {
  externalQuery: { text: string; category: string; nonce: number } | null;
  searchInput: string;
  activeCategory: string;
  onSearchInputChange: (val: string) => void;
  onCategoryChange: (cat: string) => void;
  onTriggerSearch: (q: string, cat?: string) => void;
  onQuickQuery: (q: string) => void;
  onOpenDrops: () => void;
}

interface RecentSearch {
  query: string;
  core_query: string;
  total: number;
  day: string;
  hits: number;
}

const MONITORED_STORES = [
  "Falabella",
  "Ripley",
  "Promart",
  "Oechsle",
  "PlazaVea",
  "Metro",
  "Wong",
  "Coolbox",
];

export function SearchPanel({
  externalQuery,
  searchInput,
  activeCategory,
  onSearchInputChange,
  onCategoryChange,
  onTriggerSearch,
  onQuickQuery,
  onOpenDrops,
}: SearchPanelProps) {
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [parsed, setParsed] = useState<ParsedQueryInfo | null>(null);
  const [pendingStores, setPendingStores] = useState<string[]>([]);
  const [storeStats, setStoreStats] = useState<StoreStat[]>([]);
  const [items, setItems] = useState<LiveMatchItem[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);

  const [tierFilter, setTierFilter] = useState<"all" | MatchTier>("all");
  const [storeFilter, setStoreFilter] = useState<string>("all");
  const [localDeptFilter, setLocalDeptFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"relevance" | "price_asc">("relevance");
  const [viewMode, setViewMode] = useState<"list" | "grid">("grid");

  const esRef = useRef<EventSource | null>(null);

  const loadRecent = useCallback(() => {
    fetch(`${API_URL}/api/search/recent?limit=8`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setRecentSearches(d.items || []))
      .catch(() => setRecentSearches([]));
  }, []);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  const runSearch = useCallback(
    (queryText: string, category: string) => {
      const q = queryText.trim();
      if (q.length < 2) return;

      esRef.current?.close();
      setLoading(true);
      setLoadingMore(false);
      setOffset(0);
      setHasMore(false);
      setErrorMsg(null);
      setItems([]);
      setStoreStats([]);
      setPendingStores([]);
      setParsed(null);
      setFromCache(false);
      setSelectedGroupKey(null);
      setTierFilter("all");
      setStoreFilter("all");

      const params = new URLSearchParams({ q });
      if (category && category !== "all") params.set("category", category);

      const url = `${API_URL}/api/search/stream?${params.toString()}`;
      const es = new EventSource(url);
      esRef.current = es;

      es.addEventListener("parsed", (ev) => {
        const data = JSON.parse(ev.data);
        setParsed(data.query);
        setPendingStores(data.stores || []);
      });

      es.addEventListener("cached", (ev) => {
        const data = JSON.parse(ev.data);
        setParsed(data.query);
        setStoreStats(data.stores || []);
        setItems(data.items || []);
        setPendingStores([]);
        setFromCache(true);
        setHasMore(Boolean(data.has_more ?? (data.items?.length || 0) >= 15));
      });

      es.addEventListener("store_result", (ev) => {
        const data = JSON.parse(ev.data);
        setPendingStores((prev) => prev.filter((s) => s !== data.store));
        setStoreStats((prev) => [
          ...prev,
          {
            store: data.store,
            count: data.count,
            elapsed_ms: data.elapsed_ms,
            query_used: data.query_used,
            error: data.error,
          },
        ]);
        setItems((prev) => {
          const map = new Map<string, LiveMatchItem>();
          for (const it of [...prev, ...(data.items || [])]) {
            map.set(it.url, it);
          }
          return Array.from(map.values());
        });
      });

      es.addEventListener("ai_organized", (ev) => {
        const data = JSON.parse(ev.data);
        if (Array.isArray(data.items)) {
          setItems(data.items);
        }
      });

      es.addEventListener("done", (ev) => {
        const data = JSON.parse((ev as MessageEvent).data || "{}");
        setLoading(false);
        setPendingStores([]);
        setHasMore((prev) => Boolean(data.has_more ?? prev));
        es.close();
        loadRecent();
      });

      es.onerror = async () => {
        es.close();
        try {
          const res = await fetch(`${API_URL}/api/search?${params.toString()}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          setParsed(data.query);
          setStoreStats(data.stores || []);
          setItems(data.items || []);
          setFromCache(Boolean(data.cached));
          setHasMore(Boolean(data.has_more ?? (data.items?.length || 0) >= 15));
          loadRecent();
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? `No se pudo conectar con la API (${err.message}).`
              : "Error consultando la API."
          );
        } finally {
          setLoading(false);
          setPendingStores([]);
        }
      };
    },
    [loadRecent]
  );

  useEffect(() => {
    if (externalQuery) {
      setLocalDeptFilter(externalQuery.category || "all");
      runSearch(externalQuery.text, externalQuery.category);
    } else {
      esRef.current?.close();
      setLoading(false);
      setItems([]);
      setParsed(null);
      setStoreStats([]);
      setPendingStores([]);
      setHasMore(false);
      setChatOpen(false);
      setSelectedGroupKey(null);
    }
  }, [externalQuery, runSearch]);

  useEffect(() => {
    return () => {
      esRef.current?.close();
    };
  }, []);

  const groupedAll = useMemo(() => groupProducts(items), [items]);

  const deptCounts = useMemo(() => {
    const counts: Record<string, number> = { all: groupedAll.length };
    for (const g of groupedAll) {
      const dept = inferItemDepartment(g.primary);
      counts[dept] = (counts[dept] || 0) + 1;
    }
    return counts;
  }, [groupedAll]);

  const filteredGroups = useMemo(() => {
    const tierOrder: Record<MatchTier, number> = { exact: 0, similar: 1, related: 2 };
    const list = groupedAll.filter((g) => {
      if (tierFilter !== "all" && g.bestTier !== tierFilter) return false;
      if (storeFilter !== "all" && !g.offers.some((o) => o.store === storeFilter)) return false;
      if (localDeptFilter && localDeptFilter !== "all") {
        if (inferItemDepartment(g.primary) !== localDeptFilter) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "price_asc") return a.bestPrice - b.bestPrice;
      const t = tierOrder[a.bestTier] - tierOrder[b.bestTier];
      if (t !== 0) return t;
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      const aHasSpecs = getSpecSummaryLine(a.primary.specs) ? 1 : 0;
      const bHasSpecs = getSpecSummaryLine(b.primary.specs) ? 1 : 0;
      if (bHasSpecs !== aHasSpecs) return bHasSpecs - aHasSpecs;
      if (b.offers.length !== a.offers.length) return b.offers.length - a.offers.length;
      return a.bestPrice - b.bestPrice;
    });
  }, [groupedAll, tierFilter, storeFilter, localDeptFilter, sortBy]);

  const selectedGroup = useMemo(
    () => groupedAll.find((g) => g.key === selectedGroupKey) || null,
    [groupedAll, selectedGroupKey]
  );

  const availableStores = useMemo(
    () => Array.from(new Set(items.map((i) => i.store))).sort(),
    [items]
  );

  const summary = useMemo(() => {
    if (filteredGroups.length === 0) return null;
    const exactGroups = filteredGroups.filter((g) => g.bestTier === "exact");
    const kpiPool = exactGroups.length > 0 ? exactGroups : filteredGroups;
    const minGroup = kpiPool.reduce((a, b) => (b.bestPrice < a.bestPrice ? b : a));
    const avg = kpiPool.reduce((s, g) => s + g.bestPrice, 0) / kpiPool.length;
    return {
      minItem: minGroup.offers[0],
      avg,
      totalOffers: filteredGroups.reduce((s, g) => s + g.offers.length, 0),
    };
  }, [filteredGroups]);

  const searchedCategory = externalQuery?.category || activeCategory || "all";

  const handleLoadMore = async () => {
    if (!externalQuery || loadingMore || loading || !hasMore) return;
    const nextOffset = offset + 25;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        q: externalQuery.text,
        offset: String(nextOffset),
      });
      if (searchedCategory && searchedCategory !== "all") {
        params.set("category", searchedCategory);
      }
      const res = await fetch(`${API_URL}/api/search?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const incoming: LiveMatchItem[] = data.items || [];
      const existingUrls = new Set(items.map((it) => it.url));
      const addedCount = incoming.filter((it) => !existingUrls.has(it.url)).length;
      setItems((prev) => {
        const map = new Map<string, LiveMatchItem>();
        for (const it of prev) map.set(it.url, it);
        for (const it of incoming) map.set(it.url, it);
        return Array.from(map.values());
      });
      setOffset(nextOffset);
      setHasMore(Boolean(data.has_more) && addedCount > 0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `No se pudieron cargar más resultados (${err.message}).`
          : "Error cargando más resultados."
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const showInitialHero = !externalQuery && !loading && items.length === 0;

  if (showInitialHero) {
    return (
      <div className="mx-auto max-w-5xl pt-6 pb-10 sm:pt-10">
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="text-2xl font-bold tracking-tight text-balance text-ink sm:text-3xl">
            Compara precios reales en el retail peruano
          </h1>
          <p className="mt-2 text-sm text-ink-secondary">
            Consulta en simultáneo ofertas online y con tarjeta en las principales tiendas del Perú.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onTriggerSearch(searchInput, activeCategory);
            }}
            className="mt-5 flex flex-col gap-2 sm:flex-row"
          >
            <SearchAutocomplete
              size="hero"
              value={searchInput}
              category={activeCategory}
              onChange={onSearchInputChange}
              onSelect={(text) => onTriggerSearch(text, "all")}
            />
            <button
              type="submit"
              className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold whitespace-nowrap text-white shadow-card transition hover:bg-brand-hover"
            >
              <span>Consultar</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-3.5 flex flex-wrap justify-center gap-1.5">
            {RETAIL_CATEGORIES.map((c) => {
              const selected = activeCategory === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onCategoryChange(c.id);
                    if (searchInput.trim().length >= 2) {
                      onTriggerSearch(searchInput, c.id);
                    } else if (c.defaultQuery) {
                      onTriggerSearch(c.defaultQuery, c.id);
                    }
                  }}
                  className={`h-8 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition ${
                    selected
                      ? "border-ink bg-ink text-white"
                      : "border-border-subtle bg-surface text-ink-secondary hover:border-border-strong hover:text-ink"
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-9 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-card lg:col-span-8">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
              <TrendingUp className="h-4 w-4 text-brand" />
              Últimas búsquedas y tendencias
            </div>

            {recentSearches.length === 0 ? (
              <p className="mt-4 text-xs text-ink-secondary">
                Aún no hay búsquedas guardadas hoy. Realiza una consulta arriba o elige una
                categoría para comenzar.
              </p>
            ) : (
              <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {recentSearches.map((r, idx) => (
                  <button
                    key={`${r.query}-${idx}`}
                    type="button"
                    onClick={() => onQuickQuery(r.query)}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-3.5 py-3 text-left transition hover:border-border-strong hover:shadow-card"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink">{r.query}</div>
                      <div className="mt-0.5 text-xs text-ink-muted tabular-nums">
                        {r.total} resultados
                      </div>
                    </div>
                    {r.hits > 1 ? (
                      <span className="shrink-0 text-xs font-semibold text-brand tabular-nums">
                        {r.hits}×
                      </span>
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface p-5 shadow-card lg:col-span-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                <Store className="h-4 w-4 text-brand" />
                Tiendas monitoreadas
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-2 text-[13px] font-medium text-ink-secondary">
                {MONITORED_STORES.map((st) => (
                  <div key={st} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-brand/60" />
                    <span>{st}</span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenDrops}
              className="mt-5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface-subtle px-3 text-xs font-semibold text-ink transition hover:border-border-strong hover:bg-surface-hover"
            >
              <span>Ver bajadas de hoy</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        </div>
      </div>
    );
  }

  const splitChatActive = chatOpen && (groupedAll.length > 0 || loading);

  return (
    <div
      className={
        splitChatActive
          ? "grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_384px] xl:grid-cols-[minmax(0,1fr)_400px] 2xl:grid-cols-[minmax(0,1fr)_412px]"
          : "space-y-3"
      }
    >
      <div className="min-w-0 space-y-3">
        <SearchToolbar
          totalModels={filteredGroups.length}
          totalOffers={summary?.totalOffers || 0}
          minPrice={
            summary
              ? {
                  currency: summary.minItem.currency,
                  value: summary.minItem.price,
                  store: summary.minItem.store,
                }
              : null
          }
          avgPrice={summary ? { currency: summary.minItem.currency, value: summary.avg } : null}
          parsed={parsed}
          storeStats={storeStats}
          pendingStores={pendingStores}
          fromCache={fromCache}
          loading={loading}
          tierFilter={tierFilter}
          onTierFilterChange={setTierFilter}
          storeFilter={storeFilter}
          onStoreFilterChange={setStoreFilter}
          availableStores={availableStores}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen((prev) => !prev)}
          hasProducts={groupedAll.length > 0}
          deptCounts={deptCounts}
          localDeptFilter={localDeptFilter}
          searchedCategory={searchedCategory}
          onSelectLocalDept={setLocalDeptFilter}
          onChangeSearchCategory={onCategoryChange}
        />

        {errorMsg && (
          <div className="rounded-xl border border-card-deal-border bg-card-deal-bg px-4 py-3 text-xs font-medium text-card-deal">
            {errorMsg}
          </div>
        )}

        {loading && groupedAll.length === 0 && (
          <ProductCardSkeleton viewMode={viewMode} compactCols={chatOpen} />
        )}

        {!loading && groupedAll.length === 0 && !errorMsg && (
          <div className="rounded-2xl border border-border-subtle bg-surface px-6 py-12 text-center shadow-card">
            <p className="text-sm font-semibold text-ink">
              No se encontraron productos para esta consulta.
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Prueba con un término más general o verifica el nombre del modelo.
            </p>
          </div>
        )}

        {groupedAll.length > 0 && (
          <div
            className={
              chatOpen
                ? "grid grid-cols-1 items-start gap-5 2xl:grid-cols-[224px_minmax(0,1fr)]"
                : "grid grid-cols-1 items-start gap-5 lg:grid-cols-[216px_minmax(0,1fr)]"
            }
          >
            <div
              className={
                chatOpen
                  ? "hidden 2xl:sticky 2xl:top-[68px] 2xl:block 2xl:self-start"
                  : "hidden lg:sticky lg:top-[68px] lg:block lg:self-start"
              }
            >
              <CategorySidebar
                deptCounts={deptCounts}
                localDeptFilter={localDeptFilter}
                searchedCategory={searchedCategory}
                onSelectLocal={setLocalDeptFilter}
                onChangeSearchCategory={onCategoryChange}
              />
            </div>

            <div className="min-w-0 space-y-4">
              {filteredGroups.length === 0 && (
                <div className="rounded-2xl border border-border-subtle bg-surface px-6 py-10 text-center shadow-card">
                  <p className="text-sm font-semibold text-ink">
                    Ninguno de los {groupedAll.length} modelos coincide con el filtro seleccionado.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTierFilter("all");
                      setStoreFilter("all");
                      setLocalDeptFilter("all");
                      if (searchedCategory !== "all") {
                        onCategoryChange("all");
                      }
                    }}
                    className="mt-3 h-8 rounded-lg border border-border-subtle bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-border-strong hover:bg-surface-subtle"
                  >
                    Restablecer filtros
                  </button>
                </div>
              )}

              {filteredGroups.length > 0 && viewMode === "list" && (
                <div className="space-y-2.5">
                  {filteredGroups.map((g) => (
                    <ProductListRow key={g.key} group={g} onCompare={setSelectedGroupKey} />
                  ))}
                </div>
              )}

              {filteredGroups.length > 0 && viewMode === "grid" && (
                <div
                  className={`grid grid-cols-1 gap-3.5 sm:grid-cols-2 ${
                    chatOpen ? "xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"
                  }`}
                >
                  {filteredGroups.map((g) => (
                    <ProductGridCard key={g.key} group={g} onCompare={setSelectedGroupKey} />
                  ))}
                </div>
              )}

              {filteredGroups.length > 0 && hasMore && !loading && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    disabled={loadingMore}
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-border-subtle bg-surface px-5 text-xs font-semibold text-ink shadow-card transition hover:border-border-strong hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loadingMore ? "Cargando más resultados..." : "Mostrar más resultados"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {splitChatActive && (
        <div className="fixed inset-0 z-50 bg-surface lg:sticky lg:top-[68px] lg:z-auto lg:self-start lg:bg-transparent">
          <SearchChatSidebar
            query={parsed?.core_query || externalQuery?.text || ""}
            groups={filteredGroups}
            onClose={() => setChatOpen(false)}
            onSearchSuggestion={(q) => onQuickQuery(q)}
          />
        </div>
      )}

      {selectedGroup && (
        <ProductDrawer group={selectedGroup} onClose={() => setSelectedGroupKey(null)} />
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, List, TrendingUp } from "lucide-react";
import {
  API_URL,
  LiveMatchItem,
  MatchTier,
  ParsedQueryInfo,
  StoreStat,
  formatPrice,
  inferItemDepartment,
} from "@/lib/types";
import { groupProducts } from "@/lib/grouping";
import { CategorySidebar } from "./CategorySidebar";
import { ProductGridCard, ProductListRow } from "./ProductCards";
import { ProductDrawer } from "./ProductDrawer";

interface SearchPanelProps {
  externalQuery: { text: string; category: string; nonce: number } | null;
  activeCategory: string;
  onCategoryChange: (cat: string) => void;
  onQuickQuery: (q: string) => void;
}

interface RecentSearch {
  query: string;
  core_query: string;
  total: number;
  day: string;
  hits: number;
}

export function SearchPanel({
  externalQuery,
  activeCategory,
  onCategoryChange,
  onQuickQuery,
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
    const minGroup = filteredGroups.reduce((a, b) => (b.bestPrice < a.bestPrice ? b : a));
    const avg = filteredGroups.reduce((s, g) => s + g.bestPrice, 0) / filteredGroups.length;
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

  return (
    <div className="space-y-4">
      {!parsed && !loading && items.length === 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gray-500 uppercase">
            <TrendingUp className="h-4 w-4 text-teal-700" />
            Últimas búsquedas y tendencias
          </div>

          {recentSearches.length === 0 ? (
            <p className="mt-4 text-xs text-gray-500">
              Aún no hay búsquedas guardadas hoy. Realiza una consulta arriba o elige una categoría
              para comenzar.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {recentSearches.map((r, idx) => (
                <button
                  key={`${r.query}-${idx}`}
                  type="button"
                  onClick={() => onQuickQuery(r.query)}
                  className="flex flex-col justify-between rounded-lg border border-gray-200 bg-gray-50/50 p-3.5 text-left transition hover:border-teal-600 hover:bg-white"
                >
                  <span className="line-clamp-2 text-xs font-semibold text-gray-900">
                    {r.query}
                  </span>
                  <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-gray-500">
                    <span>{r.total} resultados</span>
                    {r.hits > 1 && (
                      <span className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-800">
                        {r.hits} consultas
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {(parsed || loading) && (
        <div className="space-y-2.5 rounded-lg border border-gray-200 bg-white px-4 py-3">
          {parsed && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-gray-500">Núcleo:</span>
                <span className="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono font-medium text-teal-800">
                  {parsed.core_query}
                </span>
                {parsed.specs.length > 0 && (
                  <span className="font-mono text-[11px] text-gray-500">
                    [{parsed.specs.join(" · ")}]
                  </span>
                )}
              </div>
              {fromCache && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700">
                  ● caché del día
                </span>
              )}
            </div>
          )}

          {(pendingStores.length > 0 || storeStats.length > 0) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-100 pt-2 font-mono text-[11px] text-gray-500">
              {pendingStores.map((st) => (
                <span key={st} className="inline-flex items-center gap-1.5 text-gray-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gray-400" />
                  {st}
                </span>
              ))}
              {storeStats.map((st) => (
                <span key={st.store} className={st.error ? "text-rose-600" : "text-gray-700"}>
                  {st.store}{" "}
                  <span className="text-gray-400">
                    {st.error ? "err" : `${st.count} (${st.elapsed_ms}ms)`}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {groupedAll.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {summary && (
              <>
                <span className="font-medium text-gray-900">
                  {filteredGroups.length} modelos{" "}
                  <span className="font-normal text-gray-500">
                    ({summary.totalOffers} ofertas)
                  </span>
                </span>
                <span className="text-gray-300">|</span>
                <span className="text-gray-600">
                  Mínimo:{" "}
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {formatPrice(summary.minItem.currency, summary.minItem.price)}
                  </strong>{" "}
                  <span className="text-gray-400">({summary.minItem.store})</span>
                </span>
                <span className="text-gray-300">|</span>
                <span className="hidden text-gray-600 sm:inline">
                  Promedio:{" "}
                  <span className="font-mono text-gray-900 tabular-nums">
                    {formatPrice(summary.minItem.currency, summary.avg)}
                  </span>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as "all" | MatchTier)}
              className="h-8 rounded-md border border-gray-200 bg-white px-2 text-gray-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="all">Coincidencia: Todas</option>
              <option value="exact">Solo exactas</option>
              <option value="similar">Solo similares</option>
              <option value="related">Relacionadas</option>
            </select>

            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="h-8 rounded-md border border-gray-200 bg-white px-2 text-gray-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="all">Tienda: Todas</option>
              {availableStores.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "relevance" | "price_asc")}
              className="h-8 rounded-md border border-gray-200 bg-white px-2 text-gray-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="relevance">Orden: Relevancia</option>
              <option value="price_asc">Orden: Menor precio</option>
            </select>

            <div className="flex h-8 items-center rounded-md border border-gray-200 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                title="Lista técnica"
                className={`rounded px-2 py-1 ${
                  viewMode === "list"
                    ? "bg-teal-700 text-white"
                    : "text-gray-500 hover:text-gray-900"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                title="Grilla"
                className={`rounded px-2 py-1 ${
                  viewMode === "grid"
                    ? "bg-teal-700 text-white"
                    : "text-gray-500 hover:text-gray-900"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {groupedAll.length > 0 && (
        <div className="lg:grid lg:grid-cols-[220px_1fr] lg:items-start lg:gap-5">
          <CategorySidebar
            deptCounts={deptCounts}
            localDeptFilter={localDeptFilter}
            searchedCategory={searchedCategory}
            onSelectLocal={setLocalDeptFilter}
            onChangeSearchCategory={onCategoryChange}
          />

          <div className="min-w-0 space-y-4">
            {filteredGroups.length === 0 && (
              <div className="rounded-lg border border-gray-200 bg-white px-6 py-10 text-center">
                <p className="text-sm font-medium text-gray-900">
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
                  className="mt-3 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:border-teal-700"
                >
                  Restablecer filtros
                </button>
              </div>
            )}

            {filteredGroups.length > 0 && viewMode === "list" && (
              <div className="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white">
                {filteredGroups.map((g) => (
                  <ProductListRow key={g.key} group={g} onCompare={setSelectedGroupKey} />
                ))}
              </div>
            )}

            {filteredGroups.length > 0 && viewMode === "grid" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-xs font-medium text-gray-800 shadow-xs transition hover:border-teal-700 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loadingMore ? "Cargando más resultados..." : "Mostrar más resultados"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedGroup && (
        <ProductDrawer group={selectedGroup} onClose={() => setSelectedGroupKey(null)} />
      )}
    </div>
  );
}

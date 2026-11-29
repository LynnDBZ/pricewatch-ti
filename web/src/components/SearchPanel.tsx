"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Cpu, LayoutGrid, List, TrendingUp, X } from "lucide-react";
import {
  API_URL,
  LiveMatchItem,
  MatchTier,
  ParsedQueryInfo,
  ProductGroup,
  StoreStat,
  formatPrice,
} from "@/lib/types";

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

const TIER_LABEL: Record<MatchTier, string> = {
  exact: "Exacta",
  similar: "Similar",
  related: "Relacionada",
};

const TIER_STYLE: Record<MatchTier, string> = {
  exact: "text-emerald-700 bg-emerald-50 border-emerald-200",
  similar: "text-amber-700 bg-amber-50 border-amber-200",
  related: "text-slate-600 bg-slate-100 border-slate-200",
};

function storeTagClass(store: string): string {
  const s = store.toLowerCase();
  if (s.includes("promart")) return "bg-orange-50 text-orange-700 border-orange-200";
  if (s.includes("oechsle")) return "bg-rose-50 text-rose-700 border-rose-200";
  if (s.includes("coolbox")) return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (s.includes("plazavea")) return "bg-red-50 text-red-700 border-red-200";
  if (s.includes("metro")) return "bg-amber-50 text-amber-800 border-amber-200";
  if (s.includes("wong")) return "bg-red-50 text-red-800 border-red-200";
  if (s.includes("shopstar")) return "bg-violet-50 text-violet-700 border-violet-200";
  if (s.includes("falabella")) return "bg-lime-50 text-lime-800 border-lime-200";
  if (s.includes("ripley")) return "bg-purple-50 text-purple-700 border-purple-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function normToken(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d+)\s+(gb|tb)\b/g, "$1$2")
    .replace(/\b(nvidia|geforce|intel|amd|laptop|gamer|notebook|de|ssd|hdd|ram)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "");
}

function productGroupKey(it: LiveMatchItem): string {
  // Si hay suficientes specs clave extraídas, agrupamos por modelo base + specs para unir tiendas
  // aunque redacten ligeramente distinto el título.
  const titleAscii = it.name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d+)\s+(gb|tb)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const cpu = normToken(it.specs?.cpu);
  const gpu = normToken(it.specs?.gpu);
  const ram = normToken(it.specs?.ram);
  const storage = normToken(it.specs?.storage);

  if (cpu && (gpu || ram || storage)) {
    const brandModel = titleAscii
      .split(" ")
      .filter(
        (w) =>
          w &&
          ![
            "laptop",
            "gamer",
            "notebook",
            "portatil",
            "pulgadas",
            "de",
            "con",
            "para",
            "y",
            "en",
          ].includes(w)
      )
      .slice(0, 4)
      .join("-");
    return `${brandModel}|${cpu}|${gpu}|${ram}|${storage}`;
  }

  return titleAscii;
}

function groupProducts(items: LiveMatchItem[]): ProductGroup[] {
  const tierOrder: Record<MatchTier, number> = { exact: 0, similar: 1, related: 2 };
  const map = new Map<string, LiveMatchItem[]>();

  for (const it of items) {
    const k = productGroupKey(it);
    const list = map.get(k);
    if (list) {
      // Evitar duplicar exactamente la misma URL dentro del grupo
      if (!list.some((x) => x.url === it.url)) {
        list.push(it);
      }
    } else {
      map.set(k, [it]);
    }
  }

  const groups: ProductGroup[] = [];
  for (const [key, rawOffers] of map.entries()) {
    // Quedarnos con la oferta más barata por cada tienda para evitar duplicados de marketplace
    const byStore = new Map<string, LiveMatchItem>();
    for (const o of rawOffers) {
      const prev = byStore.get(o.store);
      if (!prev || o.price < prev.price) {
        byStore.set(o.store, o);
      }
    }
    const offers = Array.from(byStore.values()).sort((a, b) => a.price - b.price);
    const bestTierItem = [...offers].sort(
      (a, b) => tierOrder[a.match_tier] - tierOrder[b.match_tier] || b.score - a.score
    )[0];
    // Elegir como ficha principal la que tenga más specs o mejor imagen/score
    const primary =
      offers.find((o) => o.image && o.specs?.organized_by === "ai") ||
      offers.find((o) => o.image) ||
      bestTierItem;

    groups.push({
      key,
      primary,
      offers,
      bestPrice: offers[0].price,
      maxPrice: offers[offers.length - 1].price,
      bestScore: Math.max(...offers.map((o) => o.score)),
      bestTier: bestTierItem.match_tier,
    });
  }
  return groups;
}

function discountPct(fromPrice: number | null | undefined, toPrice: number): number | null {
  if (!fromPrice || fromPrice <= toPrice) return null;
  return Math.round(((fromPrice - toPrice) / fromPrice) * 100);
}

function saveProductGroup(group: ProductGroup): string {
  const encoded = encodeURIComponent(group.key);
  try {
    localStorage.setItem(`pricewatch:product:${encoded}`, JSON.stringify(group));
  } catch {
    // Ignorar si el almacenamiento está lleno o bloqueado
  }
  return `/producto?key=${encoded}`;
}

export function SearchPanel({
  externalQuery,
  activeCategory,
  onCategoryChange,
  onQuickQuery,
}: SearchPanelProps) {
  const [loading, setLoading] = useState(false);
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

  const runSearch = useCallback((queryText: string, category: string) => {
    const q = queryText.trim();
    if (q.length < 2) return;

    esRef.current?.close();
    setLoading(true);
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
      setFromCache(true);
      setStoreStats(data.stores || []);
      setItems(data.items || []);
      setPendingStores([]);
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

    es.addEventListener("done", () => {
      setLoading(false);
      setPendingStores([]);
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
  }, [loadRecent]);

  useEffect(() => {
    if (externalQuery) {
      runSearch(externalQuery.text, externalQuery.category);
    }
  }, [externalQuery, runSearch]);

  useEffect(() => {
    return () => {
      esRef.current?.close();
    };
  }, []);

  const groupedAll = useMemo(() => groupProducts(items), [items]);

  const filteredGroups = useMemo(() => {
    const tierOrder: Record<MatchTier, number> = { exact: 0, similar: 1, related: 2 };
    const list = groupedAll.filter((g) => {
      if (tierFilter !== "all" && g.bestTier !== tierFilter) return false;
      if (storeFilter !== "all" && !g.offers.some((o) => o.store === storeFilter)) return false;
      if (activeCategory && activeCategory !== "all") {
        const cat = g.primary.specs?.category || "producto";
        if (activeCategory === "componentes") {
          if (cat !== "motherboard" && cat !== "gpu") return false;
        } else if (cat !== activeCategory && cat !== "producto") {
          return false;
        }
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
  }, [groupedAll, tierFilter, storeFilter, activeCategory, sortBy]);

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
    const avg =
      filteredGroups.reduce((s, g) => s + g.bestPrice, 0) / filteredGroups.length;
    return {
      minItem: minGroup.offers[0],
      avg,
      totalOffers: filteredGroups.reduce((s, g) => s + g.offers.length, 0),
    };
  }, [filteredGroups]);

  return (
    <div className="space-y-4">
      {/* Pantalla principal: Últimas búsquedas / Tendencias */}
      {!parsed && !loading && items.length === 0 && (
        <div className="space-y-4">
          <div className="rounded-lg border border-gray-200 bg-white p-6">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-gray-500 uppercase">
              <TrendingUp className="h-4 w-4 text-teal-700" />
              Últimas búsquedas y tendencias
            </div>

            {recentSearches.length === 0 ? (
              <p className="mt-4 text-xs text-gray-500">
                Aún no hay búsquedas guardadas hoy. Realiza una consulta arriba o elige una
                categoría para comenzar.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {recentSearches.map((r) => (
                  <button
                    key={r.query}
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
        </div>
      )}

      {/* Tira de análisis + estado por tienda */}
      {(parsed || loading) && (
        <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-white px-4 py-3">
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
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-100 pt-2 font-mono text-[11px] text-zinc-500">
              {pendingStores.map((st) => (
                <span key={st} className="inline-flex items-center gap-1.5 text-zinc-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400" />
                  {st}
                </span>
              ))}
              {storeStats.map((st) => (
                <span
                  key={st.store}
                  className={st.error ? "text-rose-600" : "text-zinc-700"}
                >
                  {st.store}{" "}
                  <span className="text-zinc-400">
                    {st.error ? "err" : `${st.count} (${st.elapsed_ms}ms)`}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Barra de métricas + controles */}
      {groupedAll.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            {summary && (
              <>
                <span className="font-medium text-zinc-900">
                  {filteredGroups.length} modelos{" "}
                  <span className="font-normal text-zinc-500">
                    ({summary.totalOffers} ofertas)
                  </span>
                </span>
                <span className="text-zinc-300">|</span>
                <span className="text-zinc-600">
                  Mínimo:{" "}
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {formatPrice(summary.minItem.currency, summary.minItem.price)}
                  </strong>{" "}
                  <span className="text-zinc-400">({summary.minItem.store})</span>
                </span>
                <span className="text-zinc-300">|</span>
                <span className="hidden text-zinc-600 sm:inline">
                  Promedio:{" "}
                  <span className="font-mono text-zinc-900 tabular-nums">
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
              className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-zinc-700 focus:border-zinc-900 focus:outline-none"
            >
              <option value="all">Coincidencia: Todas</option>
              <option value="exact">Solo exactas</option>
              <option value="similar">Solo similares</option>
              <option value="related">Relacionadas</option>
            </select>

            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-zinc-700 focus:border-zinc-900 focus:outline-none"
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
              className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-zinc-700 focus:border-zinc-900 focus:outline-none"
            >
              <option value="relevance">Orden: Relevancia</option>
              <option value="price_asc">Orden: Menor precio</option>
            </select>

            <div className="flex h-8 items-center rounded-md border border-zinc-200 p-0.5">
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

      {groupedAll.length > 0 && filteredGroups.length === 0 && (
        <div className="rounded-lg border border-zinc-200 bg-white px-6 py-10 text-center">
          <p className="text-sm font-medium text-zinc-900">
            Ninguno de los {groupedAll.length} modelos coincide con el filtro seleccionado.
          </p>
          <button
            type="button"
            onClick={() => {
              setTierFilter("all");
              setStoreFilter("all");
              onCategoryChange("all");
            }}
            className="mt-3 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:border-zinc-950"
          >
            Restablecer filtros
          </button>
        </div>
      )}

      {/* Vista Lista Técnica Unificada */}
      {filteredGroups.length > 0 && viewMode === "list" && (
        <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-white">
          {filteredGroups.map((g) => {
            const it = g.primary;
            const best = g.offers[0];
            const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));
            const specLine = [
              it.specs?.cpu,
              it.specs?.gpu,
              it.specs?.ram,
              it.specs?.storage,
              it.specs?.os,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div
                key={g.key}
                className="flex flex-col justify-between gap-4 px-4 py-3.5 transition hover:bg-zinc-50/80 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-zinc-200 bg-white p-1">
                    {it.image ? (
                      <img
                        src={it.image}
                        alt={it.name}
                        className="max-h-full max-w-full object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <Cpu className="h-5 w-5 text-zinc-300" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          storeNames.length > 1
                            ? "border-teal-200 bg-teal-50 text-teal-800"
                            : storeTagClass(storeNames[0])
                        }`}
                      >
                        {storeNames.length > 1
                          ? `${storeNames.length} tiendas (${storeNames.join(", ")})`
                          : storeNames[0]}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.2 font-mono text-[10px] font-medium ${
                          TIER_STYLE[g.bestTier]
                        }`}
                      >
                        {TIER_LABEL[g.bestTier]} {g.bestScore}%
                      </span>
                    </div>

                    <h3 className="mt-0.5 line-clamp-1 text-sm font-medium text-zinc-950">
                      {it.name}
                    </h3>

                    <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                      {specLine || "Sin ficha técnica detallada en el título"}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
                  <div className="text-right">
                    {best.card_price && (
                      <div className="flex items-center justify-end gap-1.5">
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                          {best.card_name || "Tarjeta"}
                        </span>
                        <span className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                          {formatPrice(best.currency, best.card_price)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-1.5">
                      {discountPct(best.list_price, best.price) && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                          -{discountPct(best.list_price, best.price)}%
                        </span>
                      )}
                      <span className="font-mono text-base font-semibold text-teal-800 tabular-nums">
                        {g.offers.length > 1 && g.bestPrice < g.maxPrice ? "Desde " : ""}
                        {formatPrice(best.currency, g.bestPrice)}
                      </span>
                    </div>
                    {best.list_price && (
                      <div className="font-mono text-[11px] text-gray-400 line-through tabular-nums">
                        Antes {formatPrice(best.currency, best.list_price)}
                      </div>
                    )}
                    {g.offers.length > 1 && (
                      <div className="font-mono text-[10px] text-emerald-700">
                        mejor en {best.store}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedGroupKey(g.key)}
                      className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800"
                    >
                      {g.offers.length > 1 ? `Ver precios (${g.offers.length})` : "Ficha"}
                    </button>
                    <Link
                      href={`/producto?key=${encodeURIComponent(g.key)}`}
                      onClick={() => saveProductGroup(g)}
                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800"
                    >
                      Abrir
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Vista Grilla Editorial Unificada */}
      {filteredGroups.length > 0 && viewMode === "grid" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredGroups.map((g) => {
            const it = g.primary;
            const best = g.offers[0];
            const storeNames = Array.from(new Set(g.offers.map((o) => o.store)));

            return (
              <article
                key={g.key}
                className="flex flex-col justify-between rounded-lg border border-gray-200 bg-white p-4 transition hover:border-teal-400"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        storeNames.length > 1
                          ? "border-teal-200 bg-teal-50 text-teal-800"
                          : storeTagClass(storeNames[0])
                      }`}
                    >
                      {storeNames.length > 1
                        ? `${storeNames.length} tiendas`
                        : storeNames[0]}
                    </span>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                        TIER_STYLE[g.bestTier]
                      }`}
                    >
                      {TIER_LABEL[g.bestTier]} {g.bestScore}%
                    </span>
                  </div>

                  <div className="my-3 flex h-32 items-center justify-center rounded-md border border-gray-100 bg-white p-2">
                    {it.image ? (
                      <img
                        src={it.image}
                        alt={it.name}
                        className="max-h-full max-w-full object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <Cpu className="h-8 w-8 text-gray-300" />
                    )}
                  </div>

                  <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-medium text-gray-900">
                    {it.name}
                  </h3>

                  <div className="mt-2 space-y-1">
                    {best.card_price && (
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                          {best.card_name || "Tarjeta"}
                        </span>
                        <span className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                          {formatPrice(best.currency, best.card_price)}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-lg font-semibold text-teal-800 tabular-nums">
                        {g.offers.length > 1 && g.bestPrice < g.maxPrice ? "Desde " : ""}
                        {formatPrice(best.currency, g.bestPrice)}
                      </span>
                      {discountPct(best.list_price, best.price) && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                          -{discountPct(best.list_price, best.price)}%
                        </span>
                      )}
                      {g.offers.length > 1 && (
                        <span className="font-mono text-[11px] font-medium text-emerald-700">
                          en {best.store}
                        </span>
                      )}
                    </div>
                    {best.list_price && (
                      <div className="font-mono text-[11px] text-gray-400 line-through tabular-nums">
                        Antes {formatPrice(best.currency, best.list_price)}
                      </div>
                    )}
                  </div>

                  {it.specs && (it.specs.cpu || it.specs.gpu || it.specs.ram || it.specs.storage) && (
                    <p className="mt-2 line-clamp-2 font-mono text-[11px] text-gray-500">
                      {[it.specs.cpu, it.specs.gpu, it.specs.ram, it.specs.storage]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedGroupKey(g.key)}
                    className="text-xs font-medium text-teal-800 underline decoration-teal-200 underline-offset-4 hover:decoration-teal-800"
                  >
                    {g.offers.length > 1
                      ? `Comparar ${g.offers.length} tiendas`
                      : "Ver ficha técnica"}
                  </button>
                  <Link
                    href={`/producto?key=${encodeURIComponent(g.key)}`}
                    onClick={() => saveProductGroup(g)}
                    className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    Abrir
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Drawer lateral derecho: Precios por tienda + Ficha técnica */}
      {selectedGroup && (
        <div className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30">
          <div className="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l border-zinc-200 bg-white p-6">
            <div>
              <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
                <div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-500">
                    <span className="font-semibold text-zinc-950">
                      {selectedGroup.offers.length}{" "}
                      {selectedGroup.offers.length === 1 ? "tienda" : "tiendas"}
                    </span>
                    <span>·</span>
                    <span>
                      {TIER_LABEL[selectedGroup.bestTier]} {selectedGroup.bestScore}%
                    </span>
                    {selectedGroup.primary.specs?.organized_by === "ai" && <span>· Gemini</span>}
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-zinc-950">
                    {selectedGroup.primary.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGroupKey(null)}
                  className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 flex items-center gap-4">
                {selectedGroup.primary.image && (
                  <img
                    src={selectedGroup.primary.image}
                    alt={selectedGroup.primary.name}
                    className="h-20 w-20 rounded-md border border-zinc-200 object-contain p-1.5"
                  />
                )}
                <div>
                  <div className="font-mono text-[11px] text-zinc-500">Mejor precio</div>
                  <div className="font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                    {formatPrice(selectedGroup.offers[0].currency, selectedGroup.bestPrice)}
                  </div>
                </div>
              </div>

              {/* Tabla de precios por tienda */}
              <div className="mt-6">
                <div className="mb-2 font-mono text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                  Precios por tienda ({selectedGroup.offers.length})
                </div>
                <div className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
                  {selectedGroup.offers.map((offer, idx) => (
                    <div
                      key={offer.url}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-950">
                            {offer.store}
                          </span>
                          {idx === 0 && selectedGroup.offers.length > 1 && (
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
                              {offer.card_name || "Tarjeta"}: {formatPrice(offer.currency, offer.card_price)}
                            </div>
                          )}
                          <div className="font-mono font-semibold text-zinc-950 tabular-nums">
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
                          className="inline-flex items-center gap-1 rounded border border-zinc-200 px-2 py-1 font-medium text-zinc-700 hover:border-zinc-950 hover:text-zinc-950"
                        >
                          Ir
                          <ArrowUpRight className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {selectedGroup.primary.specs && (
                <div className="mt-6">
                  <div className="mb-2 font-mono text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                    Especificaciones
                  </div>
                  <dl className="divide-y divide-zinc-100 border-y border-zinc-200 text-xs">
                    {[
                      ["Procesador", selectedGroup.primary.specs.cpu],
                      ["Gráficos", selectedGroup.primary.specs.gpu],
                      ["Memoria RAM", selectedGroup.primary.specs.ram],
                      ["Almacenamiento", selectedGroup.primary.specs.storage],
                      ["Pantalla", selectedGroup.primary.specs.screen],
                      ["Sistema", selectedGroup.primary.specs.os],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="flex justify-between gap-4 py-2">
                        <dt className="text-zinc-500">{label}</dt>
                        <dd className="text-right font-mono font-medium text-zinc-950">
                          {val || "—"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {(selectedGroup.primary.matched_specs.length > 0 ||
                selectedGroup.primary.missing_specs.length > 0) && (
                <div className="mt-5 space-y-2 text-xs">
                  {selectedGroup.primary.matched_specs.length > 0 && (
                    <div>
                      <span className="text-zinc-500">Coincide: </span>
                      <span className="font-mono text-emerald-700">
                        {selectedGroup.primary.matched_specs.join(", ")}
                      </span>
                    </div>
                  )}
                  {selectedGroup.primary.missing_specs.length > 0 && (
                    <div>
                      <span className="text-zinc-500">No coincide / ausente: </span>
                      <span className="font-mono text-zinc-600">
                        {selectedGroup.primary.missing_specs.join(", ")}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-6 border-t border-gray-200 pt-4">
              <a
                href={selectedGroup.offers[0].url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800"
              >
                Abrir mejor oferta ({selectedGroup.offers[0].store})
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

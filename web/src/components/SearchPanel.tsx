"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Search,
  Sparkles,
  Zap,
  AlertCircle,
} from "lucide-react";
import {
  API_URL,
  LiveMatchItem,
  MatchTier,
  ParsedQueryInfo,
  StoreStat,
  formatPrice,
} from "@/lib/types";

const EXAMPLES = [
  "Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11",
  "MacBook Air M3 16GB",
  "Audífonos Sony WH-1000XM5",
  "iPhone 15 128GB",
];

const TIER_META: Record<MatchTier, { label: string; cls: string }> = {
  exact: {
    label: "Coincidencia exacta",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  similar: {
    label: "Variante similar",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  related: {
    label: "Relacionado",
    cls: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

export function SearchPanel() {
  const [input, setInput] = useState(EXAMPLES[0]);
  const [loading, setLoading] = useState(false);
  const [parsed, setParsed] = useState<ParsedQueryInfo | null>(null);
  const [pendingStores, setPendingStores] = useState<string[]>([]);
  const [storeStats, setStoreStats] = useState<StoreStat[]>([]);
  const [items, setItems] = useState<LiveMatchItem[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tierFilter, setTierFilter] = useState<"all" | MatchTier>("all");
  const [storeFilter, setStoreFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"relevance" | "price_asc">("relevance");

  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    return () => {
      esRef.current?.close();
    };
  }, []);

  const runSearch = (queryText: string) => {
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

    const url = `${API_URL}/api/search/stream?q=${encodeURIComponent(q)}`;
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

    es.addEventListener("done", () => {
      setLoading(false);
      setPendingStores([]);
      es.close();
    });

    es.onerror = async () => {
      es.close();
      // Fallback silencioso al endpoint JSON estándar si SSE falla
      try {
        const res = await fetch(`${API_URL}/api/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setParsed(data.query);
        setStoreStats(data.stores || []);
        setItems(data.items || []);
        setFromCache(Boolean(data.cached));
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
  };

  const filteredItems = useMemo(() => {
    const tierOrder: Record<MatchTier, number> = { exact: 0, similar: 1, related: 2 };
    const list = items.filter((it) => {
      if (tierFilter !== "all" && it.match_tier !== tierFilter) return false;
      if (storeFilter !== "all" && it.store !== storeFilter) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "price_asc") return a.price - b.price;
      const t = tierOrder[a.match_tier] - tierOrder[b.match_tier];
      if (t !== 0) return t;
      if (b.score !== a.score) return b.score - a.score;
      return a.price - b.price;
    });
  }, [items, tierFilter, storeFilter, sortBy]);

  const availableStores = useMemo(
    () => Array.from(new Set(items.map((i) => i.store))).sort(),
    [items]
  );

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(input);
          }}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ej: Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-3 pr-4 pl-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || input.trim().length < 2}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
            {loading ? "Buscando en vivo..." : "Buscar en tiendas"}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Ejemplos:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setInput(ex);
                runSearch(ex);
              }}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
            >
              {ex}
            </button>
          ))}
        </div>

        {parsed && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-indigo-800">
              <Sparkles className="h-3.5 w-3.5" />
              Consulta núcleo:
            </span>
            <code className="rounded bg-white px-2 py-0.5 font-mono font-semibold text-indigo-700 shadow-xs">
              {parsed.core_query}
            </code>
            {parsed.specs.length > 0 && (
              <>
                <span className="text-slate-400">|</span>
                <span className="font-medium text-slate-600">Specs detectadas:</span>
                {parsed.specs.map((spec) => (
                  <span
                    key={spec}
                    className="rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200"
                  >
                    {spec}
                  </span>
                ))}
              </>
            )}
            {fromCache && (
              <span className="ml-auto rounded-full bg-emerald-100 px-2.5 py-0.5 font-medium text-emerald-800">
                Resultado desde caché
              </span>
            )}
          </div>
        )}

        {(pendingStores.length > 0 || storeStats.length > 0) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {pendingStores.map((st) => (
              <span
                key={st}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                {st}
              </span>
            ))}
            {storeStats.map((st) => (
              <span
                key={st.store}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                  st.error
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                }`}
              >
                {st.error ? (
                  <AlertCircle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <strong>{st.store}</strong>
                <span>
                  {st.error ? "timeout/error" : `${st.count} (${st.elapsed_ms} ms)`}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {items.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">Coincidencia:</span>
              {(["all", "exact", "similar", "related"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTierFilter(t)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    tierFilter === t
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {t === "all" ? "Todas" : TIER_META[t].label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-700"
              >
                <option value="all">Todas las tiendas</option>
                {availableStores.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "relevance" | "price_asc")}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-700"
              >
                <option value="relevance">Orden: Relevancia inteligente</option>
                <option value="price_asc">Orden: Menor precio</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredItems.map((it) => {
              const tier = TIER_META[it.match_tier];
              return (
                <article
                  key={it.url}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:shadow-md"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {it.store}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tier.cls}`}
                      >
                        {tier.label} · {it.score}%
                      </span>
                    </div>

                    {it.image && (
                      <div className="flex h-36 items-center justify-center overflow-hidden rounded-xl bg-slate-50 p-2">
                        <img
                          src={it.image}
                          alt={it.name}
                          className="max-h-full max-w-full object-contain"
                          loading="lazy"
                        />
                      </div>
                    )}

                    <h3 className="line-clamp-2 text-sm font-semibold text-slate-900">
                      {it.name}
                    </h3>

                    {(it.matched_specs.length > 0 || it.missing_specs.length > 0) && (
                      <div className="flex flex-wrap gap-1">
                        {it.matched_specs.map((s) => (
                          <span
                            key={`ok-${s}`}
                            className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700"
                          >
                            ✓ {s}
                          </span>
                        ))}
                        {it.missing_specs.map((s) => (
                          <span
                            key={`miss-${s}`}
                            className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700"
                          >
                            ? {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-lg font-bold text-slate-900">
                      {formatPrice(it.currency, it.price)}
                    </span>
                    <a
                      href={it.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-600"
                    >
                      Ver tienda
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

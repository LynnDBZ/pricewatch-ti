"use client";

import { useEffect, useState } from "react";
import { Activity, Database, Search, TrendingDown } from "lucide-react";
import { API_URL, HealthStatus } from "@/lib/types";
import { SearchPanel } from "@/components/SearchPanel";
import { CatalogPanel } from "@/components/CatalogPanel";
import { DropsPanel } from "@/components/DropsPanel";

type Tab = "search" | "catalog" | "drops";

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("search");
  const [health, setHealth] = useState<HealthStatus | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              PriceWatch <span className="text-indigo-600">TI</span>
            </h1>
            <p className="text-xs text-slate-500">
              Búsqueda inteligente en vivo (1–4 s) e historial verificado de precios
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {health ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-medium text-emerald-700">
                <Activity className="h-3.5 w-3.5" />
                API {health.db_backend} · caché {health.cache_backend}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 font-medium text-slate-600">
                API: {API_URL}
              </span>
            )}
          </div>
        </div>

        <div className="mx-auto flex max-w-6xl gap-1 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              tab === "search"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Search className="h-4 w-4" />
            Búsqueda en vivo
          </button>
          <button
            type="button"
            onClick={() => setTab("catalog")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              tab === "catalog"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <Database className="h-4 w-4" />
            Catálogo e historial
          </button>
          <button
            type="button"
            onClick={() => setTab("drops")}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              tab === "drops"
                ? "border-indigo-600 text-indigo-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <TrendingDown className="h-4 w-4" />
            Bajadas del día
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {tab === "search" && <SearchPanel />}
        {tab === "catalog" && <CatalogPanel />}
        {tab === "drops" && <DropsPanel />}
      </main>
    </div>
  );
}

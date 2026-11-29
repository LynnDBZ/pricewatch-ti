"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { API_URL, HealthStatus } from "@/lib/types";
import { SearchPanel } from "@/components/SearchPanel";
import { CatalogPanel } from "@/components/CatalogPanel";
import { DropsPanel } from "@/components/DropsPanel";

type Tab = "search" | "catalog" | "drops";

const QUICK_QUERIES = [
  { label: "ROG Strix G16 RTX 5070", query: "Laptop ROG Strix G16 U9 16GB RAM 1TB RTX 5070 8GB W11" },
  { label: "MacBook Air M3 16GB", query: "MacBook Air M3 16GB" },
  { label: "iPhone 15 128GB", query: "iPhone 15 128GB" },
  { label: "Sony WH-1000XM5", query: "Audífonos Sony WH-1000XM5" },
];

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("search");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [searchInput, setSearchInput] = useState(QUICK_QUERIES[0].query);
  const [submittedQuery, setSubmittedQuery] = useState<{ text: string; nonce: number } | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  const triggerSearch = (q: string) => {
    const clean = q.trim();
    if (clean.length < 2) return;
    setTab("search");
    setSearchInput(clean);
    setSubmittedQuery({ text: clean, nonce: Date.now() });
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-950">
      {/* Barra superior minimalista de 56px */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-8">
            <button
              type="button"
              onClick={() => setTab("search")}
              className="flex items-center gap-2 text-sm font-semibold tracking-tight text-zinc-950"
            >
              <span className="inline-block h-2 w-2 rounded-full bg-zinc-950" />
              PriceWatch
              <span className="font-mono text-[11px] font-normal text-zinc-400">PE</span>
            </button>

            <nav className="flex h-14 items-center gap-6">
              {(
                [
                  ["search", "Consulta"],
                  ["catalog", "Historial"],
                  ["drops", "Bajadas"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`relative flex h-full items-center text-[13px] font-medium transition ${
                    tab === id ? "text-zinc-950" : "text-zinc-500 hover:text-zinc-900"
                  }`}
                >
                  {label}
                  {tab === id && (
                    <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-zinc-950" />
                  )}
                </button>
              ))}
            </nav>
          </div>

          {health && (
            <div className="hidden items-center gap-2 font-mono text-[11px] text-zinc-500 sm:flex">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-600" />
              <span>
                {health.stores_enabled} tiendas · {health.db_backend}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Área de consulta rápida */}
      {tab === "search" && (
        <section className="border-b border-zinc-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerSearch(searchInput);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Modelo o especificaciones (ej. Laptop ROG Strix G16 U9 16GB 1TB RTX 5070)"
                  className="h-11 w-full rounded-lg border border-zinc-300 bg-white pr-4 pl-10 text-sm text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-zinc-950 px-5 text-sm font-medium text-white transition hover:bg-zinc-800"
              >
                Consultar
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
              <span>Ejemplos:</span>
              {QUICK_QUERIES.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => triggerSearch(q.query)}
                  className="underline decoration-zinc-300 underline-offset-4 transition hover:text-zinc-950 hover:decoration-zinc-950"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {tab === "search" && (
          <SearchPanel externalQuery={submittedQuery} onQuickQuery={triggerSearch} />
        )}
        {tab === "catalog" && <CatalogPanel />}
        {tab === "drops" && <DropsPanel />}
      </main>
    </div>
  );
}

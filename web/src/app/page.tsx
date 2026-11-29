"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { API_URL, HealthStatus, RETAIL_CATEGORIES } from "@/lib/types";
import { SearchPanel } from "@/components/SearchPanel";
import { SearchAutocomplete } from "@/components/SearchAutocomplete";
import { CatalogPanel } from "@/components/CatalogPanel";
import { DropsPanel } from "@/components/DropsPanel";

type Tab = "search" | "catalog" | "drops";

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("search");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [submittedQuery, setSubmittedQuery] = useState<{
    text: string;
    category: string;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  const triggerSearch = (q: string, cat = selectedCategory) => {
    const clean = q.trim();
    const fallback = RETAIL_CATEGORIES.find((c) => c.id === cat)?.defaultQuery || "";
    const finalQuery = clean.length >= 2 ? clean : fallback;
    if (finalQuery.length < 2) return;
    setTab("search");
    setSearchInput(clean);
    setSelectedCategory(cat);
    setSubmittedQuery({ text: finalQuery, category: cat, nonce: Date.now() });
  };

  const handleCategorySelect = (catId: string) => {
    setSelectedCategory(catId);
    if (searchInput.trim().length >= 2) {
      triggerSearch(searchInput, catId);
    } else if (catId !== "all") {
      const cat = RETAIL_CATEGORIES.find((c) => c.id === catId);
      if (cat?.defaultQuery) {
        triggerSearch(cat.defaultQuery, catId);
      }
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-gray-900">
      {/* Barra superior minimalista de 56px */}
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-8">
            <button
              type="button"
              onClick={() => setTab("search")}
              className="flex items-center gap-2 text-sm font-semibold tracking-tight text-gray-900"
            >
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal-700" />
              PriceWatch
              <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
                PE
              </span>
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
                    tab === id ? "text-teal-800" : "text-gray-500 hover:text-gray-900"
                  }`}
                >
                  {label}
                  {tab === id && (
                    <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-teal-700" />
                  )}
                </button>
              ))}
            </nav>
          </div>

          {health && (
            <div className="hidden items-center gap-2 sm:flex">
              <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 font-mono text-[11px] text-emerald-800">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-600" />
                <span>
                  {health.stores_enabled} tiendas · {health.db_backend}
                </span>
              </div>
              <div
                title={health.ai_status || ""}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                  health.ai_enabled
                    ? "border-teal-200 bg-teal-50 text-teal-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    health.ai_enabled ? "bg-teal-600" : "bg-amber-500"
                  }`}
                />
                <span>{health.ai_enabled ? "IA activa" : "IA inactiva"}</span>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Área de consulta rápida + categorías */}
      {tab === "search" && (
        <section className="border-b border-gray-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerSearch(searchInput, "all");
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <SearchAutocomplete
                value={searchInput}
                category={selectedCategory}
                onChange={setSearchInput}
                onSelect={(text) => {
                  triggerSearch(text, "all");
                }}
              />

              <button
                type="submit"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 text-sm font-medium text-white transition hover:bg-teal-800"
              >
                Consultar
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {/* Barra de categorías rápidas */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-gray-500">Categorías:</span>
              {RETAIL_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleCategorySelect(c.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                    selectedCategory === c.id
                      ? "border-teal-700 bg-teal-50 text-teal-800"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-400 hover:text-gray-900"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {tab === "search" && (
          <SearchPanel
            externalQuery={submittedQuery}
            activeCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            onQuickQuery={(q) => triggerSearch(q, "all")}
          />
        )}
        {tab === "catalog" && <CatalogPanel />}
        {tab === "drops" && <DropsPanel />}
      </main>
    </div>
  );
}

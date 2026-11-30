"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Store } from "lucide-react";
import { API_URL, HealthStatus, RETAIL_CATEGORIES } from "@/lib/types";
import { SearchPanel } from "@/components/SearchPanel";
import { SearchAutocomplete } from "@/components/SearchAutocomplete";
import { CatalogPanel } from "@/components/CatalogPanel";
import { DropsPanel } from "@/components/DropsPanel";

type Tab = "search" | "catalog" | "drops";

function HomeInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q")?.trim() || "";
  const urlCat = searchParams.get("cat")?.trim() || "all";

  const [tab, setTab] = useState<Tab>("search");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [selectedCategory, setSelectedCategory] = useState<string>(urlCat);
  const [submittedQuery, setSubmittedQuery] = useState<{
    text: string;
    category: string;
    nonce: number;
  } | null>(urlQuery.length >= 2 ? { text: urlQuery, category: urlCat, nonce: 1 } : null);

  const healthRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (urlQuery.length >= 2) {
      setTab("search");
      setSearchInput(urlQuery);
      setSelectedCategory(urlCat);
      setSubmittedQuery((prev) =>
        prev && prev.text === urlQuery && prev.category === urlCat
          ? prev
          : { text: urlQuery, category: urlCat, nonce: Date.now() }
      );
      try {
        sessionStorage.setItem(
          "pricewatch:lastSearch",
          JSON.stringify({ q: urlQuery, cat: urlCat })
        );
      } catch {
        // Ignorar si sessionStorage no está disponible
      }
    } else if (!urlQuery) {
      setSubmittedQuery(null);
      setSearchInput("");
      setSelectedCategory("all");
    }
  }, [urlQuery, urlCat]);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (healthRef.current && !healthRef.current.contains(e.target as Node)) {
        setHealthOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const triggerSearch = (q: string, cat = selectedCategory) => {
    const clean = q.trim();
    const fallback = RETAIL_CATEGORIES.find((c) => c.id === cat)?.defaultQuery || "";
    const finalQuery = clean.length >= 2 ? clean : fallback;
    if (finalQuery.length < 2) return;
    setTab("search");
    setSearchInput(clean || finalQuery);
    setSelectedCategory(cat);
    setSubmittedQuery({ text: finalQuery, category: cat, nonce: Date.now() });
    try {
      sessionStorage.setItem("pricewatch:lastSearch", JSON.stringify({ q: finalQuery, cat }));
    } catch {
      // Ignorar si sessionStorage no está disponible
    }
    const params = new URLSearchParams({ q: finalQuery });
    if (cat && cat !== "all") params.set("cat", cat);
    const target = `/?${params.toString()}`;
    if (urlQuery !== finalQuery || urlCat !== cat) {
      router.push(target);
    }
  };

  const resetToHome = () => {
    setTab("search");
    setSubmittedQuery(null);
    setSearchInput("");
    setSelectedCategory("all");
    router.push("/");
  };

  const hasActiveSearch = tab === "search" && submittedQuery !== null;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 h-14 border-b border-border-subtle bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-[1680px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex h-full min-w-0 items-center gap-6">
            <button
              type="button"
              onClick={resetToHome}
              className="flex shrink-0 items-baseline gap-1 text-[17px] font-bold tracking-tight whitespace-nowrap text-ink"
            >
              PriceWatch
              <span className="align-super text-[10px] font-bold text-brand">PE</span>
            </button>

            <nav className="hidden h-full items-center gap-1 md:flex">
              {(
                [
                  ["search", "Consulta"],
                  ["catalog", "Historial"],
                  ["drops", "Bajadas"],
                ] as const
              ).map(([id, label]) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`relative flex h-full shrink-0 items-center px-3 text-sm font-medium whitespace-nowrap transition ${
                      active
                        ? "text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-brand"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>
          </div>

          {hasActiveSearch && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerSearch(searchInput, "all");
              }}
              className="hidden max-w-xl flex-1 items-center gap-2 md:flex"
            >
              <SearchAutocomplete
                size="compact"
                value={searchInput}
                category={selectedCategory}
                onChange={setSearchInput}
                onSelect={(text) => triggerSearch(text, "all")}
              />
              <button
                type="submit"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold whitespace-nowrap text-white transition hover:bg-brand-hover"
              >
                <span>Consultar</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          )}

          {health && (
            <div ref={healthRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setHealthOpen((p) => !p)}
                aria-expanded={healthOpen}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap text-ink-secondary transition hover:bg-surface-hover hover:text-ink"
              >
                <Store className="h-3.5 w-3.5 text-ink-muted" />
                <span>{health.stores_enabled} tiendas</span>
              </button>

              {healthOpen && (
                <div
                  style={{ boxShadow: "var(--shadow-popover)" }}
                  className="absolute top-full right-0 z-40 mt-2 w-60 rounded-xl border border-border-subtle bg-surface p-3 text-xs"
                >
                  <div className="font-semibold text-ink">Estado de cobertura</div>
                  <dl className="mt-2 space-y-1.5 text-ink-secondary">
                    <div className="flex justify-between">
                      <dt>Tiendas activas</dt>
                      <dd className="font-semibold text-ink tabular-nums">
                        {health.stores_enabled}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Asistente IA</dt>
                      <dd className={health.ai_enabled ? "font-semibold text-brand" : "text-ink-muted"}>
                        {health.ai_enabled ? "Disponible" : "Inactiva"}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Estado API</dt>
                      <dd className="font-semibold text-discount">Operativa</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Navegación móvil (no sticky) */}
      <div className="border-b border-border-subtle bg-surface px-4 py-2 md:hidden">
        <nav className="flex items-center gap-1">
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
              className={`h-8 flex-1 rounded-lg text-xs font-semibold transition ${
                tab === id ? "bg-brand-soft text-brand" : "text-ink-secondary hover:bg-surface-subtle"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {hasActiveSearch && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              triggerSearch(searchInput, "all");
            }}
            className="mt-2 flex items-center gap-2"
          >
            <SearchAutocomplete
              size="compact"
              value={searchInput}
              category={selectedCategory}
              onChange={setSearchInput}
              onSelect={(text) => triggerSearch(text, "all")}
            />
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center rounded-lg bg-brand px-3 text-xs font-semibold text-white"
            >
              Buscar
            </button>
          </form>
        )}
      </div>

      <main className="mx-auto max-w-[1680px] px-4 py-3 sm:px-6 lg:py-4">
        {tab === "search" && (
          <SearchPanel
            externalQuery={submittedQuery}
            searchInput={searchInput}
            activeCategory={selectedCategory}
            onSearchInputChange={setSearchInput}
            onCategoryChange={setSelectedCategory}
            onTriggerSearch={triggerSearch}
            onQuickQuery={(q) => triggerSearch(q, "all")}
            onOpenDrops={() => setTab("drops")}
          />
        )}
        {tab === "catalog" && <CatalogPanel />}
        {tab === "drops" && <DropsPanel />}
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <HomeInner />
    </Suspense>
  );
}

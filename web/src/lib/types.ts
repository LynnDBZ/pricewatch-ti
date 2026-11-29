export type MatchTier = "exact" | "similar" | "related";

export interface ParsedQueryInfo {
  raw: string;
  core_query: string;
  fallback_query: string | null;
  specs: string[];
}

export interface StoreStat {
  store: string;
  count: number;
  elapsed_ms: number;
  query_used: string;
  error: string | null;
}

export interface ProductSpecs {
  category: string;
  cpu: string | null;
  gpu: string | null;
  ram: string | null;
  storage: string | null;
  screen: string | null;
  os: string | null;
  organized_by: string;
}

export interface LiveMatchItem {
  store: string;
  name: string;
  url: string;
  price: number;
  list_price?: number | null;
  card_price?: number | null;
  card_name?: string | null;
  currency: string;
  image: string | null;
  score: number;
  match_tier: MatchTier;
  matched_specs: string[];
  missing_specs: string[];
  specs?: ProductSpecs;
}

export interface ProductGroup {
  key: string;
  primary: LiveMatchItem;
  offers: LiveMatchItem[];
  bestPrice: number;
  maxPrice: number;
  bestScore: number;
  bestTier: MatchTier;
}

export interface PricePoint {
  day: string;
  price: number;
}

export interface CatalogItem {
  id: number;
  store: string;
  name: string;
  url: string;
  image: string | null;
  currency: string;
  latest_day: string;
  latest_price: number;
  prev_price: number;
  min_price: number;
  change_pct: number;
  series: PricePoint[];
}

export interface DropItem {
  name: string;
  store: string;
  url: string;
  currency: string;
  price_now: number;
  price_before: number;
  saving_amount: number;
  change_pct: number;
  lowest_in_window: boolean;
  window_avg?: number;
  vs_window_avg_pct?: number;
}

export interface DropsResponse {
  date: string | null;
  summary: string;
  facts: {
    date: string;
    window_days: number;
    threshold_pct: number;
    products_tracked: number;
    stores_tracked: number;
    new_products: number;
    drops_total: number;
    rises_total: number;
    top_drops: DropItem[];
  } | null;
}

export interface HealthStatus {
  status: string;
  db_backend: string;
  cache_backend: string;
  stores_enabled: number;
}

export interface SuggestItem {
  text: string;
  category: string | null;
  category_id: string | null;
  source: "local" | "google";
}

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export function formatPrice(currency: string, amount: number): string {
  const symbol = currency === "PEN" ? "S/" : currency;
  return `${symbol} ${amount.toLocaleString("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

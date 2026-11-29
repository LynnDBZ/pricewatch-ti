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
  canonical_model?: string | null;
  cpu: string | null;
  gpu: string | null;
  ram: string | null;
  storage: string | null;
  screen: string | null;
  os: string | null;
  organized_by: string;
  attributes?: Record<string, string | null> | null;
}

export function getSpecEntries(specs?: ProductSpecs | null): Array<[string, string]> {
  if (!specs) return [];
  const entries: Array<[string, string]> = [];
  if (specs.category && specs.category !== "producto" && specs.category !== "otro") {
    entries.push(["Categoría", specs.category]);
  }

  const attrs = specs.attributes;
  if (attrs && Object.keys(attrs).length > 0) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v && k.toLowerCase() !== "categoría" && k.toLowerCase() !== "categoria") {
        entries.push([k, v]);
      }
    }
    return entries;
  }

  const fallback: Array<[string, string | null | undefined]> = [
    ["Procesador (CPU)", specs.cpu],
    ["Gráficos (GPU)", specs.gpu],
    ["Memoria RAM", specs.ram],
    ["Almacenamiento", specs.storage],
    ["Pantalla", specs.screen],
    ["Sistema Operativo", specs.os],
  ];
  for (const [label, val] of fallback) {
    if (val) entries.push([label, val]);
  }
  return entries;
}

export function getSpecSummaryLine(specs?: ProductSpecs | null): string {
  if (!specs) return "";
  const core = [specs.cpu, specs.gpu, specs.ram, specs.storage].filter(Boolean);
  if (core.length > 0) return core.join(" · ");
  if (specs.attributes) {
    const vals = Object.values(specs.attributes).filter((v): v is string => Boolean(v));
    if (vals.length > 0) return vals.slice(0, 4).join(" · ");
  }
  return specs.screen || "";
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
  department?: string;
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
  ai_enabled?: boolean;
  ai_status?: string;
  ai_model?: string;
}

export interface SuggestItem {
  text: string;
  category: string | null;
  category_id: string | null;
  source: "local" | "google";
}

export interface ChatCardItem {
  idx: number;
  key: string;
  name: string;
  store: string;
  url: string;
  image: string | null;
  price: number;
  list_price?: number | null;
  card_price?: number | null;
  card_name?: string | null;
  currency: string;
  badge: string;
  reason: string;
}

export interface ChatBar {
  label: string;
  price: number;
  card_price?: number | null;
  card_name?: string | null;
  currency: string;
}

export interface ChatDiagramBranch {
  criteria: string;
  choice: string;
  detail: string;
  url?: string | null;
  key?: string | null;
}

export interface ChatSuggestionItem {
  query: string;
  reason?: string;
}

export interface ChatSpecMetric {
  label: string;
  scores: number[];
  notes: string[];
}

export type ChatBlock =
  | { type: "cards"; title: string; items: ChatCardItem[] }
  | { type: "chart"; title: string; bars: ChatBar[] }
  | { type: "diagram"; title: string; root: string; branches: ChatDiagramBranch[] }
  | { type: "table"; title: string; headers: string[]; rows: string[][] }
  | { type: "spec_bars"; title: string; models: string[]; metrics: ChatSpecMetric[] }
  | { type: "suggestions"; title: string; items: ChatSuggestionItem[] };

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  blocks?: ChatBlock[];
}

export const RETAIL_CATEGORIES = [
  { id: "all", label: "Todas", defaultQuery: "" },
  { id: "tecnologia", label: "Tecnología y Cómputo", defaultQuery: "laptop" },
  { id: "celulares", label: "Celulares y Audio", defaultQuery: "celular" },
  { id: "tv_gaming", label: "TV y Gaming", defaultQuery: "smart tv" },
  { id: "electrohogar", label: "Electrohogar", defaultQuery: "refrigeradora" },
  { id: "hogar", label: "Hogar y Ferretería", defaultQuery: "escritorio" },
  { id: "oficina", label: "Oficina y Útiles", defaultQuery: "cuaderno" },
  { id: "supermercado", label: "Supermercado", defaultQuery: "arroz" },
  { id: "moda_deportes", label: "Moda y Deportes", defaultQuery: "zapatillas" },
] as const;

export function inferItemDepartment(item: LiveMatchItem): string {
  if (item.department && item.department !== "otros") {
    return item.department;
  }
  const low = item.name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/\b(refrigeradora|lavadora|microondas|licuadora|freidora|olla arrocera|aspiradora|hervidor|cafetera)\b/.test(low)) {
    return "electrohogar";
  }
  if (/\b(televisor|smart tv|oled tv|qled|playstation|ps5|nintendo|xbox|consola|silla gamer)\b/.test(low)) {
    return "tv_gaming";
  }
  if (/\b(cuaderno|anillado|libreta|folder|archivador|lapicero|papel bond|tinta|toner)\b/.test(low)) {
    return "oficina";
  }
  if (/\b(arroz|azucar|aceite|leche|fideos|atun|detergente|shampoo|papel higienico)\b/.test(low)) {
    return "supermercado";
  }
  if (/\b(zapatilla|zapato|polera|casaca|pantalon|perfume|bicicleta|trotadora)\b/.test(low)) {
    return "moda_deportes";
  }
  if (/\b(escritorio|sofa|sillon|colchon|ropero|taladro|herramienta|lampara|camara de seguridad)\b/.test(low)) {
    return "hogar";
  }
  if (/\b(celular|smartphone|iphone|poco |redmi|smartwatch|audifono|auricular|earbuds|airpods|parlante)\b/.test(low)) {
    return "celulares";
  }
  if (
    item.specs?.category === "laptop" ||
    item.specs?.category === "monitor" ||
    item.specs?.category === "motherboard" ||
    item.specs?.category === "gpu" ||
    /\b(laptop|notebook|macbook|tablet|ipad|monitor|impresora|ssd|ram|teclado|mouse|router)\b/.test(low)
  ) {
    return "tecnologia";
  }
  if (item.specs?.category === "celular" || item.specs?.category === "auriculares") {
    return "celulares";
  }
  return item.department || "otros";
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

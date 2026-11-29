import { API_URL, LiveMatchItem, MatchTier, ProductGroup, ProductSpecs } from "./types";

export const TIER_LABEL: Record<MatchTier, string> = {
  exact: "Exacta",
  similar: "Similar",
  related: "Relacionada",
};

export const TIER_STYLE: Record<MatchTier, string> = {
  exact: "text-emerald-700 bg-emerald-50 border-emerald-200",
  similar: "text-amber-700 bg-amber-50 border-amber-200",
  related: "text-slate-600 bg-slate-100 border-slate-200",
};

export function storeTagClass(store: string): string {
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

export function discountPct(
  fromPrice: number | null | undefined,
  toPrice: number
): number | null {
  if (!fromPrice || fromPrice <= toPrice) return null;
  return Math.round(((fromPrice - toPrice) / fromPrice) * 100);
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

export function productGroupKey(it: LiveMatchItem): string {
  const canon = it.specs?.canonical_model
    ?.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d+)\s+(gb|tb|kg|hz|mp)\b/g, "$1$2")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (canon && canon.length >= 6) {
    return `canon:${canon}`;
  }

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

export function mergeGroupSpecs(offers: LiveMatchItem[]): ProductSpecs | undefined {
  const withSpecs = offers.filter(
    (o): o is LiveMatchItem & { specs: ProductSpecs } => Boolean(o.specs)
  );
  if (withSpecs.length === 0) return undefined;

  const prioritized = [...withSpecs].sort((a, b) => {
    const aiDiff =
      (b.specs.organized_by === "ai" ? 1 : 0) - (a.specs.organized_by === "ai" ? 1 : 0);
    if (aiDiff !== 0) return aiDiff;
    const countA = Object.keys(a.specs.attributes || {}).length;
    const countB = Object.keys(b.specs.attributes || {}).length;
    if (countB !== countA) return countB - countA;
    return a.price - b.price;
  });

  const mergedAttrs: Record<string, string> = {};
  const seenAttrKeys = new Set<string>();
  let category = prioritized[0].specs.category;
  let canonicalModel = prioritized[0].specs.canonical_model ?? null;
  let cpu = prioritized[0].specs.cpu;
  let gpu = prioritized[0].specs.gpu;
  let ram = prioritized[0].specs.ram;
  let storage = prioritized[0].specs.storage;
  let screen = prioritized[0].specs.screen;
  let os = prioritized[0].specs.os;
  let organizedBy = prioritized[0].specs.organized_by;

  for (const offer of prioritized) {
    const s = offer.specs;
    if ((!category || category === "producto" || category === "otro") && s.category) {
      category = s.category;
    }
    canonicalModel = canonicalModel || s.canonical_model || null;
    cpu = cpu || s.cpu;
    gpu = gpu || s.gpu;
    ram = ram || s.ram;
    storage = storage || s.storage;
    screen = screen || s.screen;
    os = os || s.os;
    if (s.organized_by === "ai") organizedBy = "ai";

    if (s.attributes) {
      for (const [k, v] of Object.entries(s.attributes)) {
        const cleanVal = (v || "").trim();
        const keyNorm = k.trim().toLowerCase();
        if (!cleanVal || seenAttrKeys.has(keyNorm)) continue;
        seenAttrKeys.add(keyNorm);
        mergedAttrs[k.trim()] = cleanVal;
      }
    }
  }

  return {
    category,
    canonical_model: canonicalModel,
    cpu,
    gpu,
    ram,
    storage,
    screen,
    os,
    organized_by: organizedBy,
    attributes: Object.keys(mergedAttrs).length > 0 ? mergedAttrs : null,
  };
}

export function groupProducts(items: LiveMatchItem[]): ProductGroup[] {
  const tierOrder: Record<MatchTier, number> = { exact: 0, similar: 1, related: 2 };
  const map = new Map<string, LiveMatchItem[]>();

  for (const it of items) {
    const k = productGroupKey(it);
    const list = map.get(k);
    if (list) {
      if (!list.some((x) => x.url === it.url)) {
        list.push(it);
      }
    } else {
      map.set(k, [it]);
    }
  }

  const groups: ProductGroup[] = [];
  for (const [key, rawOffers] of map.entries()) {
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
    const basePrimary =
      offers.find((o) => o.image && o.specs?.organized_by === "ai") ||
      offers.find((o) => o.image) ||
      bestTierItem;
    const mergedSpecs = mergeGroupSpecs(offers);
    const primary = mergedSpecs ? { ...basePrimary, specs: mergedSpecs } : basePrimary;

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

export function saveProductGroup(group: ProductGroup): string {
  const encoded = encodeURIComponent(group.key);
  try {
    localStorage.setItem(`pricewatch:product:${encoded}`, JSON.stringify(group));
  } catch {
    // Ignorar si el almacenamiento local está lleno o bloqueado
  }
  fetch(`${API_URL}/api/products/snapshot`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: group.key, group }),
    keepalive: true,
  }).catch(() => {});
  return `/producto?key=${encoded}`;
}

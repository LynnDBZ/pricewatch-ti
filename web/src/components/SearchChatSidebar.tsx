"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Cpu, Send, Sparkles, Trash2, X } from "lucide-react";
import { API_URL, ChatBlock, ChatMessage, ProductGroup, formatPrice } from "@/lib/types";
import { saveProductGroup } from "@/lib/grouping";
import { PriceDisplay } from "./PriceDisplay";
import { StoreBadge } from "./StoreBadge";

function cleanAnswerText(text: string): string {
  return text.replace(/\s*\(\s*idx\s*\d+\s*\)/gi, "").trim();
}

interface SearchChatSidebarProps {
  query: string;
  groups: ProductGroup[];
  onClose: () => void;
}

function truncateChars(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function wrapTwoLines(text: string, maxChars: number): [string, string | null] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean, null];
  const cut = clean.lastIndexOf(" ", maxChars);
  const idx = cut > 12 ? cut : maxChars;
  const line1 = clean.slice(0, idx).trim();
  const rest = clean.slice(idx).trim();
  return [line1, truncateChars(rest, maxChars)];
}

function PriceBarsSvg({
  title,
  bars,
}: {
  title: string;
  bars: Extract<ChatBlock, { type: "chart" }>["bars"];
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(...bars.map((b) => b.price), 1);
  const minEffective = Math.min(
    ...bars.map((b) => (b.card_price && b.card_price < b.price ? b.card_price : b.price))
  );
  const rowH = 52;
  const svgH = bars.length * rowH + 8;
  const hasAnyCard = bars.some((b) => b.card_price && b.card_price < b.price);

  const activeBar = hoveredIdx !== null ? bars[hoveredIdx] : null;
  const activeSavings = activeBar
    ? maxVal -
      (activeBar.card_price && activeBar.card_price < activeBar.price
        ? activeBar.card_price
        : activeBar.price)
    : maxVal - minEffective;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-secondary">
        <span className="font-semibold text-ink">{title}</span>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-slate-300" />
            Normal
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-brand" />
            Mejor
          </span>
          {hasAnyCard && (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-[2px] bg-card-deal" />
              Tarjeta
            </span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 340 ${svgH}`} className="block h-auto w-full" role="img">
        {bars.map((b, i) => {
          const y = i * rowH;
          const isCardWin = Boolean(b.card_price && b.card_price < b.price);
          const effectivePrice = isCardWin && b.card_price ? b.card_price : b.price;
          const isBestOverall = effectivePrice <= minEffective + 0.01;
          const normalW = Math.max(24, Math.round((b.price / maxVal) * 340));
          const cardW =
            isCardWin && b.card_price
              ? Math.max(20, Math.round((b.card_price / maxVal) * 340))
              : 0;
          const dimmed = hoveredIdx !== null && hoveredIdx !== i;

          return (
            <g
              key={`${b.label}-${i}`}
              opacity={dimmed ? 0.45 : 1}
              className="cursor-pointer transition-opacity duration-150"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <title>{b.label}</title>
              <text x="0" y={y + 12} fill="#0f172a" fontSize="11" fontWeight="600">
                {truncateChars(b.label, 34)}
              </text>
              <text
                x="340"
                y={y + 12}
                textAnchor="end"
                fill={isCardWin ? "#be123c" : isBestOverall ? "#0f766e" : "#0f172a"}
                fontSize="11.5"
                fontWeight="700"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatPrice(b.currency, effectivePrice)}
              </text>

              <rect x="0" y={y + 19} width="340" height="8" rx="4" fill="#f1f3f5" />
              <rect
                x="0"
                y={y + 19}
                width={normalW}
                height="8"
                rx="4"
                fill={isBestOverall && !isCardWin ? "#0f766e" : "#cbd5e1"}
              />

              {isCardWin && b.card_price && (
                <>
                  <rect x="0" y={y + 31} width={cardW} height="6" rx="3" fill="#be123c" />
                  <text
                    x="340"
                    y={y + 37}
                    textAnchor="end"
                    fill="#64748b"
                    fontSize="9.5"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    Normal {formatPrice(b.currency, b.price)} · {b.card_name || "Tarjeta"}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>

      {activeSavings > 0.5 && bars.length > 1 && (
        <div className="mt-2 border-t border-border-subtle pt-1.5 text-[11px] text-ink-secondary tabular-nums">
          {activeBar ? truncateChars(activeBar.label, 24) : "Mejor opción"} ahorra{" "}
          <strong className="font-semibold text-discount">
            {formatPrice(bars[0].currency, activeSavings)}
          </strong>{" "}
          frente al más alto en gráfico.
        </div>
      )}
    </div>
  );
}

function DecisionDiagramSvg({
  title,
  root,
  branches,
  groupByKey,
}: {
  title: string;
  root: string;
  branches: Extract<ChatBlock, { type: "diagram" }>["branches"];
  groupByKey: Map<string, ProductGroup>;
}) {
  const router = useRouter();
  const [hoverBranch, setHoverBranch] = useState<number | null>(null);
  const startY = 52;
  const nodeH = 68;
  const gapY = 10;
  const totalH = startY + branches.length * nodeH + Math.max(0, branches.length - 1) * gapY + 8;
  const lastCy = startY + (branches.length - 1) * (nodeH + gapY) + nodeH / 2;

  const openBranch = (br: Extract<ChatBlock, { type: "diagram" }>["branches"][number]) => {
    const grp = br.key ? groupByKey.get(br.key) : undefined;
    if (grp) {
      saveProductGroup(grp);
      router.push(`/producto?key=${encodeURIComponent(grp.key)}`);
      return;
    }
    if (br.url) {
      window.open(br.url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="rounded-xl border border-border-subtle bg-surface p-3">
      <div className="mb-2 text-[11px] font-semibold text-ink">{title}</div>
      <svg viewBox={`0 0 340 ${totalH}`} className="block h-auto w-full" role="img">
        <rect x="10" y="6" width="320" height="34" rx="10" fill="#0f172a" />
        <text x="170" y="27" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="600">
          {truncateChars(root, 42)}
        </text>

        <line x1="22" y1="40" x2="22" y2={lastCy} stroke="#cbd5e1" strokeWidth="1.5" />

        {branches.map((br, i) => {
          const ny = startY + i * (nodeH + gapY);
          const cy = ny + nodeH / 2;
          const isHover = hoverBranch === i;
          const clickable = Boolean((br.key && groupByKey.has(br.key)) || br.url);
          const [line1, line2] = wrapTwoLines(br.choice, 36);
          const detailParts = br.detail.split("·").map((s) => s.trim());
          const rightPrice = detailParts[0] || "";
          const bottomStore = detailParts.slice(1).join(" · ");

          return (
            <g
              key={`${br.criteria}-${i}`}
              className={clickable ? "cursor-pointer" : undefined}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              onMouseEnter={() => setHoverBranch(i)}
              onMouseLeave={() => setHoverBranch(null)}
              onClick={() => clickable && openBranch(br)}
              onKeyDown={(e) => {
                if (clickable && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  openBranch(br);
                }
              }}
            >
              <path
                d={`M 22 ${cy - 14} C 22 ${cy}, 26 ${cy}, 38 ${cy}`}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="1.5"
              />
              <circle cx="38" cy={cy} r="3" fill="#0f766e" />

              <rect
                x="38"
                y={ny}
                width="292"
                height={nodeH}
                rx="10"
                fill={isHover ? "#f0fdfa" : "#ffffff"}
                stroke={isHover ? "#0f766e" : "#e6e8ec"}
                strokeWidth="1.2"
              />

              <text x="50" y={ny + 18} fill="#0f766e" fontSize="10" fontWeight="700">
                {truncateChars(br.criteria.toUpperCase(), 24)}
              </text>
              {rightPrice && (
                <text
                  x="318"
                  y={ny + 18}
                  textAnchor="end"
                  fill="#0f172a"
                  fontSize="11.5"
                  fontWeight="700"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {truncateChars(rightPrice, 14)}
                </text>
              )}

              <text x="50" y={ny + 35} fill="#334155" fontSize="11" fontWeight="500">
                <tspan x="50" dy="0">
                  {line1}
                </tspan>
                {line2 && (
                  <tspan x="50" dy="13">
                    {line2}
                  </tspan>
                )}
              </text>

              <text x="50" y={ny + 59} fill="#64748b" fontSize="10">
                {truncateChars(bottomStore || (clickable ? "Oferta verificada" : br.detail), 24)}
              </text>
              {clickable && (
                <text x="318" y={ny + 59} textAnchor="end" fill="#0f766e" fontSize="10" fontWeight="600">
                  Abrir ficha →
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ChatBlockView({
  block,
  groupByKey,
}: {
  block: ChatBlock;
  groupByKey: Map<string, ProductGroup>;
}) {
  if (block.type === "chart") {
    return <PriceBarsSvg title={block.title} bars={block.bars} />;
  }

  if (block.type === "diagram") {
    return (
      <DecisionDiagramSvg
        title={block.title}
        root={block.root}
        branches={block.branches}
        groupByKey={groupByKey}
      />
    );
  }

  if (block.type === "cards") {
    return (
      <div className="space-y-2">
        <div className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
          {block.title}
        </div>
        <div className="space-y-2">
          {block.items.map((item) => {
            const grp = item.key ? groupByKey.get(item.key) : undefined;
            return (
              <div
                key={`${item.idx}-${item.url}`}
                className="rounded-xl border border-border-subtle bg-surface p-2.5 transition hover:border-border-strong"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-semibold text-brand">{item.badge}</span>
                  <StoreBadge bestStore={item.store} variant="inline" />
                </div>

                <div className="mt-1.5 flex gap-2.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-surface-subtle p-1">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="max-h-full max-w-full object-contain mix-blend-multiply"
                      />
                    ) : (
                      <Cpu className="h-5 w-5 text-ink-muted" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="line-clamp-2 text-xs font-semibold text-ink">{item.name}</div>
                    <PriceDisplay
                      currency={item.currency}
                      price={item.price}
                      cardPrice={item.card_price}
                      cardName={item.card_name}
                      size="xs"
                    />
                  </div>
                </div>

                {item.reason && (
                  <p className="mt-1.5 text-[11px] leading-snug text-ink-secondary">{item.reason}</p>
                )}

                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {grp ? (
                    <Link
                      href={`/producto?key=${encodeURIComponent(grp.key)}`}
                      onClick={() => saveProductGroup(grp)}
                      className="flex h-7 items-center justify-center rounded-lg bg-ink text-[11px] font-semibold text-white transition hover:bg-slate-800"
                    >
                      Abrir ficha
                    </Link>
                  ) : (
                    <span className="flex h-7 items-center justify-center rounded-lg bg-surface-subtle text-[11px] text-ink-muted">
                      Oferta actual
                    </span>
                  )}
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-7 items-center justify-center gap-1 rounded-lg border border-border-subtle bg-surface text-[11px] font-medium text-ink transition hover:bg-surface-subtle"
                  >
                    <span>Ir a tienda</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
        {block.title}
      </div>
      <div className="overflow-x-auto pw-scroll rounded-xl border border-border-subtle bg-surface">
        <table className="w-full text-left text-[11.5px]">
          <thead className="border-b border-border-subtle bg-surface-subtle/80 text-[10px] font-semibold tracking-wider text-ink-secondary uppercase">
            <tr>
              {block.headers.map((h, i) => (
                <th
                  key={`${h}-${i}`}
                  className={`px-2.5 py-1.5 whitespace-nowrap ${
                    i === 0 ? "sticky left-0 bg-surface-subtle/95" : ""
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle/70">
            {block.rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => {
                  const isNumeric = /^S\/\s|\d+%$/.test(cell.trim());
                  return (
                    <td
                      key={cIdx}
                      className={`px-2.5 py-1.5 ${
                        cIdx === 0
                          ? "sticky left-0 bg-surface font-medium text-ink"
                          : isNumeric
                            ? "text-right font-mono text-ink tabular-nums"
                            : "text-ink-secondary"
                      }`}
                    >
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SearchChatSidebar({ query, groups, onClose }: SearchChatSidebarProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const groupByKey = new Map(groups.map((g) => [g.key, g]));

  useEffect(() => {
    setMessages([]);
  }, [query]);

  useEffect(() => {
    if (messages.length === 0 && !loading) return;
    const el = listRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, loading]);

  const sendQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || loading || groups.length === 0) return;

    const historyPayload = messages.slice(-4).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setInput("");
    setLoading(true);

    const compactProducts = groups.slice(0, 25).map((g) => {
      const best = g.offers[0];
      return {
        key: g.key,
        name: g.primary.name,
        store: best.store,
        url: best.url,
        image: g.primary.image,
        price: best.price,
        list_price: best.list_price ?? null,
        card_price: best.card_price ?? null,
        card_name: best.card_name ?? null,
        currency: best.currency,
        stores_count: g.offers.length,
        tier: g.bestTier,
        specs: g.primary.specs || {},
      };
    });

    try {
      const res = await fetch(`${API_URL}/api/search/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          query,
          products: compactProducts,
          history: historyPayload,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer || "Aquí tienes el análisis:",
          blocks: Array.isArray(data.blocks) ? data.blocks : [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "No se pudo consultar al asistente en este momento. Intenta nuevamente.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside className="flex h-dvh flex-col overflow-hidden bg-surface lg:h-[calc(100vh-80px)] lg:rounded-2xl lg:border lg:border-border-subtle lg:shadow-card">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ink text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-[13px] leading-tight font-semibold text-ink">Asistente Analista</h3>
            <p className="text-[11px] leading-tight text-ink-muted">
              Sobre {Math.min(groups.length, 25)} productos en pantalla
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              title="Limpiar chat"
              aria-label="Limpiar chat"
              className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar asistente"
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto pw-scroll px-3.5 py-3">
        {messages.length === 0 && !loading && (
          <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/50 p-4 text-center text-xs leading-relaxed text-ink-secondary">
            Pregunta qué modelo conviene más según precio, tarjeta, tienda o características.
            También puedes pedir comparativas en gráfico, diagrama o tabla.
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            className={
              m.role === "user"
                ? "ml-8 rounded-2xl rounded-br-sm bg-ink px-3.5 py-2.5 text-[13px] leading-relaxed text-white"
                : "space-y-2.5 rounded-xl bg-surface-subtle/60 p-3 text-[13px] leading-relaxed text-ink"
            }
          >
            <p>{m.role === "assistant" ? cleanAnswerText(m.text) : m.text}</p>
            {m.blocks && m.blocks.length > 0 && (
              <div className="space-y-3 pt-1">
                {m.blocks.map((blk, bIdx) => (
                  <ChatBlockView key={bIdx} block={blk} groupByKey={groupByKey} />
                ))}
              </div>
            )}
          </div>
        ))}

        {loading && (
          <div className="rounded-xl bg-surface-subtle/80 px-3.5 py-2.5 text-xs font-medium text-brand">
            Analizando productos y generando vista...
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="shrink-0 border-t border-border-subtle bg-surface p-2.5"
      >
        <div className="flex items-center gap-1.5 rounded-xl border border-border-strong bg-surface-subtle/60 p-1 transition focus-within:border-brand focus-within:bg-surface focus-within:ring-2 focus-within:ring-brand/15">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pregunta sobre estos resultados..."
            disabled={loading || groups.length === 0}
            className="flex-1 bg-transparent px-2.5 py-1.5 text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim() || groups.length === 0}
            aria-label="Enviar consulta"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}

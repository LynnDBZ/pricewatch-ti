"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { API_URL, SuggestItem } from "@/lib/types";

interface Props {
  value: string;
  category: string;
  onChange: (val: string) => void;
  onSelect: (text: string, categoryId?: string | null) => void;
  size?: "compact" | "hero";
  placeholder?: string;
}

function HighlightedSuggestion({ text, query }: { text: string; query: string }) {
  const queryTokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (queryTokens.length === 0) {
    return <span className="font-semibold text-ink">{text}</span>;
  }

  const parts = text.split(/(\s+)/);
  return (
    <span>
      {parts.map((part, idx) => {
        if (/^\s+$/.test(part)) return <span key={idx}>{part}</span>;
        const low = part.toLowerCase();
        const matchesQuery = queryTokens.some((qt) => low.includes(qt));
        return (
          <span
            key={idx}
            className={matchesQuery ? "font-normal text-ink-secondary" : "font-semibold text-ink"}
          >
            {part}
          </span>
        );
      })}
    </span>
  );
}

export function SearchAutocomplete({
  value,
  category,
  onChange,
  onSelect,
  size = "compact",
  placeholder = "Busca un producto, modelo o especificación...",
}: Props) {
  const [items, setItems] = useState<SuggestItem[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const clean = value.trim();
    if (clean.length < 2) {
      setItems([]);
      setActiveIdx(-1);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_URL}/api/search/suggest?q=${encodeURIComponent(clean)}&category=${encodeURIComponent(category)}&limit=10`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.items)) {
          setItems(data.items);
          setActiveIdx(-1);
        }
      } catch {
        // Ignora cancelaciones de AbortController o fallos temporales de red
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, category]);

  const handlePick = (item: SuggestItem) => {
    setOpen(false);
    setActiveIdx(-1);
    onSelect(item.text, item.category_id);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || items.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((prev) => (prev + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
      setActiveIdx(-1);
    } else if (e.key === "Enter" && activeIdx >= 0 && items[activeIdx]) {
      e.preventDefault();
      handlePick(items[activeIdx]);
    }
  };

  const inputCls =
    size === "hero"
      ? "h-12 rounded-xl border-border-strong bg-surface pr-9 pl-10 text-sm shadow-card"
      : "h-9 rounded-lg border-border-subtle bg-surface-subtle pr-8 pl-9 text-xs";

  return (
    <div ref={containerRef} className="relative flex-1">
      <Search
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-muted ${
          size === "hero" ? "left-3.5 h-4 w-4" : "left-3 h-3.5 w-3.5"
        }`}
      />
      <input
        type="text"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={`w-full border text-ink placeholder:text-ink-muted transition focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/15 focus:outline-none ${inputCls}`}
      />

      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            setItems([]);
            setOpen(false);
          }}
          aria-label="Limpiar búsqueda"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-ink-muted transition hover:bg-surface-hover hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && items.length > 0 && (
        <div
          style={{ boxShadow: "var(--shadow-popover)" }}
          className="absolute right-0 left-0 z-40 mt-1.5 overflow-hidden rounded-xl border border-border-subtle bg-surface"
        >
          <ul
            role="listbox"
            className="max-h-80 divide-y divide-border-subtle/70 overflow-y-auto pw-scroll py-1"
          >
            {items.map((item, idx) => {
              const isActive = idx === activeIdx;
              return (
                <li key={`${item.source}:${item.text}`}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePick(item);
                    }}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition sm:text-sm ${
                      isActive ? "bg-brand-soft" : "hover:bg-surface-subtle"
                    }`}
                  >
                    <div className="min-w-0 flex-1 truncate">
                      <HighlightedSuggestion text={item.text} query={value} />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

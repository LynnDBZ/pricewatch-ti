"use client";

import { RETAIL_CATEGORIES } from "@/lib/types";

interface CategorySidebarProps {
  deptCounts: Record<string, number>;
  localDeptFilter: string;
  searchedCategory: string;
  onSelectLocal: (catId: string) => void;
  onChangeSearchCategory: (catId: string) => void;
  variant?: "sidebar" | "popover";
}

export function CategorySidebar({
  deptCounts,
  localDeptFilter,
  searchedCategory,
  onSelectLocal,
  onChangeSearchCategory,
  variant = "sidebar",
}: CategorySidebarProps) {
  const isSidebar = variant === "sidebar";

  const wrapperCls = isSidebar
    ? "max-h-[calc(100vh-84px)] overflow-y-auto pw-scroll rounded-xl border border-border-subtle bg-surface p-2.5 shadow-card"
    : "max-h-[60vh] overflow-y-auto pw-scroll";

  return (
    <aside className={wrapperCls}>
      <div className="mb-1 flex items-center justify-between px-2.5 py-1">
        <h3 className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
          Departamentos
        </h3>
        {localDeptFilter !== "all" && (
          <button
            type="button"
            onClick={() => {
              if (searchedCategory === "all") {
                onSelectLocal("all");
              } else {
                onChangeSearchCategory("all");
              }
            }}
            className="text-[11px] font-semibold text-brand hover:underline"
          >
            Ver todas
          </button>
        )}
      </div>

      <div className="flex flex-col gap-0.5">
        {RETAIL_CATEGORIES.map((cat) => {
          const count = deptCounts[cat.id] || 0;
          const isActive = localDeptFilter === cat.id;
          if (cat.id !== "all" && searchedCategory === "all" && count === 0) {
            return null;
          }
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                if (searchedCategory === "all") {
                  onSelectLocal(cat.id);
                } else if (cat.id !== localDeptFilter) {
                  onChangeSearchCategory(cat.id);
                }
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                isActive
                  ? "bg-brand-soft font-semibold text-brand"
                  : "text-ink-secondary hover:bg-surface-subtle hover:text-ink"
              }`}
            >
              <span className="truncate">{cat.label}</span>
              {count > 0 && (
                <span
                  className={`text-xs tabular-nums ${
                    isActive ? "font-semibold text-brand" : "text-ink-muted"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}

        {(deptCounts.otros || 0) > 0 && searchedCategory === "all" && (
          <button
            type="button"
            onClick={() => onSelectLocal("otros")}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
              localDeptFilter === "otros"
                ? "bg-brand-soft font-semibold text-brand"
                : "text-ink-secondary hover:bg-surface-subtle hover:text-ink"
            }`}
          >
            <span className="truncate">Otros productos</span>
            <span
              className={`text-xs tabular-nums ${
                localDeptFilter === "otros" ? "font-semibold text-brand" : "text-ink-muted"
              }`}
            >
              {deptCounts.otros}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}

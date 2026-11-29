"use client";

import { RETAIL_CATEGORIES } from "@/lib/types";

interface CategorySidebarProps {
  deptCounts: Record<string, number>;
  localDeptFilter: string;
  searchedCategory: string;
  onSelectLocal: (catId: string) => void;
  onChangeSearchCategory: (catId: string) => void;
}

export function CategorySidebar({
  deptCounts,
  localDeptFilter,
  searchedCategory,
  onSelectLocal,
  onChangeSearchCategory,
}: CategorySidebarProps) {
  return (
    <aside className="mb-4 rounded-lg border border-gray-200 bg-white p-3.5 lg:sticky lg:top-20 lg:mb-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="font-mono text-[11px] font-semibold tracking-wider text-gray-500 uppercase">
          Categorías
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
            className="text-[11px] font-medium text-teal-700 hover:underline"
          >
            Ver todas
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1">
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
              className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                isActive
                  ? "bg-teal-50 font-semibold text-teal-800"
                  : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
              }`}
            >
              <span className="truncate">{cat.label}</span>
              {count > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    isActive ? "bg-teal-100 text-teal-900" : "bg-gray-100 text-gray-500"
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
            className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition ${
              localDeptFilter === "otros"
                ? "bg-teal-50 font-semibold text-teal-800"
                : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
            }`}
          >
            <span className="truncate">Otros productos</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                localDeptFilter === "otros"
                  ? "bg-teal-100 text-teal-900"
                  : "bg-gray-100 text-gray-500"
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

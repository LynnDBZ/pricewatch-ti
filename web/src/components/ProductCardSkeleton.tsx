"use client";

interface ProductCardSkeletonProps {
  viewMode: "grid" | "list";
  count?: number;
  compactCols?: boolean;
}

export function ProductCardSkeleton({
  viewMode,
  count = 8,
  compactCols = false,
}: ProductCardSkeletonProps) {
  const items = Array.from({ length: count });

  if (viewMode === "list") {
    return (
      <div className="space-y-2.5">
        {items.map((_, idx) => (
          <div
            key={idx}
            className="flex animate-pulse items-center gap-4 rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 shadow-card"
          >
            <div className="h-16 w-16 shrink-0 rounded-lg bg-surface-subtle" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 w-28 rounded bg-surface-subtle" />
              <div className="h-4 w-3/4 rounded bg-surface-subtle" />
              <div className="h-3 w-1/2 rounded bg-surface-subtle" />
            </div>
            <div className="hidden shrink-0 items-center gap-3 sm:flex">
              <div className="h-5 w-24 rounded bg-surface-subtle" />
              <div className="h-8 w-20 rounded-lg bg-surface-subtle" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-1 gap-3.5 sm:grid-cols-2 ${
        compactCols ? "xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"
      }`}
    >
      {items.map((_, idx) => (
        <div
          key={idx}
          className="flex animate-pulse flex-col rounded-xl border border-border-subtle bg-surface p-3 shadow-card"
        >
          <div className="aspect-[4/3] w-full rounded-lg bg-surface-subtle" />
          <div className="mt-2.5 flex justify-between">
            <div className="h-3 w-16 rounded bg-surface-subtle" />
            <div className="h-3 w-14 rounded bg-surface-subtle" />
          </div>
          <div className="mt-2 h-4 w-full rounded bg-surface-subtle" />
          <div className="mt-1.5 h-4 w-2/3 rounded bg-surface-subtle" />
          <div className="mt-2 h-3 w-3/4 rounded bg-surface-subtle" />
          <div className="mt-4 h-6 w-28 rounded bg-surface-subtle" />
          <div className="mt-3 flex gap-2 border-t border-border-subtle pt-2.5">
            <div className="h-8 flex-1 rounded-lg bg-surface-subtle" />
            <div className="h-8 w-8 rounded-lg bg-surface-subtle" />
          </div>
        </div>
      ))}
    </div>
  );
}

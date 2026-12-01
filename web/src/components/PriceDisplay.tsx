"use client";

import { formatPrice } from "@/lib/types";

interface PriceDisplayProps {
  currency: string;
  price: number;
  listPrice?: number | null;
  cardPrice?: number | null;
  cardName?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  align?: "left" | "right";
  storeNote?: string | null;
  reserveSecondarySpace?: boolean;
  showSavings?: boolean;
}

const MAIN_SIZE: Record<NonNullable<PriceDisplayProps["size"]>, string> = {
  xs: "text-sm",
  sm: "text-base",
  md: "text-[20px]",
  lg: "text-2xl",
  xl: "text-[28px]",
};

function formatAmount(amount: number): string {
  return amount.toLocaleString("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function PriceDisplay({
  currency,
  price,
  listPrice,
  cardPrice,
  cardName,
  size = "md",
  align = "left",
  storeNote,
  reserveSecondarySpace = false,
  showSavings = false,
}: PriceDisplayProps) {
  const symbol = currency === "PEN" ? "S/" : currency;
  const effectiveMain = cardPrice && cardPrice < price ? cardPrice : price;
  const hasCardDeal = Boolean(cardPrice && cardPrice < price);
  const hasListStrike = Boolean(listPrice && listPrice > price);
  const savingsAmount = hasListStrike && listPrice ? listPrice - effectiveMain : 0;
  const alignCls = align === "right" ? "items-end text-right" : "items-start text-left";
  const rowJustify = align === "right" ? "justify-end" : "justify-start";

  if (hasCardDeal && cardPrice) {
    return (
      <div className={`flex flex-col ${alignCls}`}>
        <div className={`flex flex-wrap items-center gap-1.5 ${rowJustify}`}>
          <span className="inline-flex items-center rounded border border-card-deal-border bg-card-deal-bg px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-card-deal uppercase">
            {cardName || "Tarjeta"}
          </span>
          <span
            className={`font-sans font-bold tracking-tight text-card-deal tabular-nums ${MAIN_SIZE[size]}`}
          >
            <span className="mr-1 text-[0.7em] font-semibold">{symbol}</span>
            {formatAmount(cardPrice)}
          </span>
        </div>

        <div
          className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted tabular-nums ${rowJustify}`}
        >
          <span>Online {formatPrice(currency, price)}</span>
          {hasListStrike && listPrice && (
            <span className="line-through">Antes {formatPrice(currency, listPrice)}</span>
          )}
          {showSavings && savingsAmount > 0.5 && (
            <span className="font-medium text-discount">
              Ahorras {formatPrice(currency, savingsAmount)}
            </span>
          )}
          {storeNote && <span className="text-ink-secondary">{storeNote}</span>}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col ${alignCls}`}>
      <div className={`flex flex-wrap items-baseline gap-x-2 ${rowJustify}`}>
        <span
          className={`font-sans font-bold tracking-tight text-ink tabular-nums ${MAIN_SIZE[size]}`}
        >
          <span className="mr-1 text-[0.7em] font-semibold text-ink-secondary">{symbol}</span>
          {formatAmount(price)}
        </span>
        {storeNote && <span className="text-xs font-medium text-ink-secondary">{storeNote}</span>}
      </div>

      {hasListStrike && listPrice ? (
        <div
          className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums ${rowJustify}`}
        >
          <span className="text-ink-muted line-through">
            Antes {formatPrice(currency, listPrice)}
          </span>
          {showSavings && savingsAmount > 0.5 && (
            <span className="font-medium text-discount">
              Ahorras {formatPrice(currency, savingsAmount)}
            </span>
          )}
        </div>
      ) : reserveSecondarySpace ? (
        <div className="mt-0.5 min-h-[16px]" aria-hidden="true" />
      ) : null}
    </div>
  );
}

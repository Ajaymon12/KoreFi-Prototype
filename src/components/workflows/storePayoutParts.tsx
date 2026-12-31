"use client";
// Shared by the two tables of the store payouts dashboard (StorePayoutsDashboard, DoorDashOffers). They're drawn like
// Payout check's (moncafe/board/blocks): the Master table, whose names stay put while the figures scroll sideways.
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { dataTable, grid, headRowOf, nameCellOf } from "@/components/finance/reportParts";
import { inset } from "@/components/mvp3/pageParts";
import { cn } from "@/lib/utils";

/** "$1,234", with a real minus sign. */
export const usd = (cents: number) => `${Math.round(cents / 100) < 0 ? "−" : ""}$${Math.abs(Math.round(cents / 100)).toLocaleString("en-US")}`;
export const pct = (n: number | null) => (n === null ? "–" : `${Math.abs(n * 100) < 0.05 ? "" : n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(1)}%`);

/** A figure's cell. */
export const num = cn(grid, "px-3 text-right align-middle whitespace-nowrap tabular-nums");
export const quiet = "text-body-sm text-(--color-text-secondary)";

/** `head`: the header cells. `children`: the rows, given the name cell's style. */
export function FigureTable({ label, head, children }: { label: string; head: (name: string) => React.ReactNode; children: (name: string) => React.ReactNode }) {
  const [x, setX] = useState(false);
  const name = cn(nameCellOf({ x, y: false }), "min-w-40 whitespace-nowrap");
  return (
    // What opens under a row is as wide as what shows of the table (100cqw), so opening one never widens it.
    <div className="@container">
      <div className="overflow-x-auto" onScroll={(e) => setX(e.currentTarget.scrollLeft > 0)}>
        <table aria-label={label} className={dataTable}>
          <thead><tr className={headRowOf(false)}>{head(name)}</tr></thead>
          <tbody>{children(name)}</tbody>
        </table>
      </div>
    </div>
  );
}

/** A row's name, which opens the rows under it. */
export function StoreToggle({ open, onToggle, name, sub }: { open: boolean; onToggle: () => void; name: string; sub?: string }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className={cn("flex min-h-10 w-full items-center gap-2 px-3 text-left", inset)}>
      <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-(--color-text-tertiary) transition-transform duration-150", open && "rotate-90")} />
      <span>{name}</span>
      {sub && <span className={quiet}>{sub}</span>}
    </button>
  );
}

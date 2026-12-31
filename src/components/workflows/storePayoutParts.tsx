"use client";
// Shared by the tables of the store payouts dashboard (StorePayoutsDashboard and the Store… files beside it). They're drawn like
// Payout check's (moncafe/board/blocks): the Master table, whose names stay put while the figures scroll sideways.
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { dataTable, grid, headRowOf, nameCellOf, rowCls, strongRow } from "@/components/finance/reportParts";
import { inset } from "@/components/mvp3/pageParts";
import type { PayoutApp } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";

/** "$1,234", with a real minus sign. */
export const usd = (cents: number) => `${Math.round(cents / 100) < 0 ? "−" : ""}$${Math.abs(Math.round(cents / 100)).toLocaleString("en-US")}`;
export const pct = (n: number | null) => (n === null ? "–" : `${Math.abs(n * 100) < 0.05 ? "" : n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(1)}%`);

/** "$22.18" */
export const usd2 = (cents: number) => `${Math.round(cents) < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
/** "+12%", for a change. */
export const upDown = (n: number | null) => (n === null ? "–" : Math.round(n * 100) === 0 ? "0%" : `${n > 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`);
export const count = (n: number) => Math.round(n).toLocaleString("en-US");
/** Our names for the apps → their logos'. */
export const SOURCE: Record<PayoutApp, string> = { DoorDash: "doordash", "Uber Eats": "ubereats", Grubhub: "grubhub" };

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

/** A table whose rows don't open: a name, then its figures. `strong`: the total. `sub`: a quiet second line under a figure. */
export type PlainRow = { name: React.ReactNode; key: string; strong?: boolean; cells: (React.ReactNode | { v: React.ReactNode; sub?: React.ReactNode; bad?: boolean })[] };
export function PlainTable({ label, first, cols, rows }: { label: string; first: string; cols: string[]; rows: PlainRow[] }) {
  return (
    <FigureTable
      label={label}
      head={(name) => (
        <>
          <th scope="col" className={cn(name, "text-(--color-text-secondary)")}>{first}</th>
          {cols.map((c) => <th scope="col" key={c} className={cn(num, "font-normal")}>{c}</th>)}
        </>
      )}
    >
      {(name) =>
        rows.map((r) => (
          <tr key={r.key} className={cn(rowCls, r.strong && strongRow)}>
            <th scope="row" className={cn(name, r.strong && "font-medium")}>{r.name}</th>
            {r.cells.map((c, i) => {
              const x = c !== null && typeof c === "object" && "v" in c ? c : { v: c };
              return (
                <td key={cols[i]} className={cn(num, r.strong && "font-medium", "bad" in x && x.bad && "text-(--color-text-danger)")}>
                  {x.v}
                  {"sub" in x && x.sub && <span className={cn(quiet, "ml-2 font-normal")}>{x.sub}</span>}
                </td>
              );
            })}
          </tr>
        ))
      }
    </FigureTable>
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

/** Detail that's there when it's wanted: a title and one line on what's inside, closed until it's clicked. */
export function Fold({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <details className="group/fold border-(--color-border-default) not-first:border-t">
      <summary className={cn("flex cursor-pointer list-none items-center gap-4 px-5 py-4 hover:bg-(--color-neutral-lightest) [&::-webkit-details-marker]:hidden", inset)}>
        <span className="min-w-0 flex-1">
          <span className="block text-body-md font-medium text-(--color-text-primary)">{title}</span>
          <span className={cn("block", quiet)}>{note}</span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-(--color-text-tertiary) transition-transform duration-150 group-open/fold:rotate-90" />
      </summary>
      <div className="space-y-2.5 px-5 pb-5">{children}</div>
    </details>
  );
}

"use client";
// Shared by the tables of the store payouts dashboard (StorePayoutsDashboard and the Store… files beside it). They're drawn like
// Payout check's (moncafe/board/blocks): the Master table, whose names stay put while the figures scroll sideways.
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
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

/** `head`: the header cells. `children`: the rows, given the name cell's style. `over`: a row of group names above the header.
 *  The header stays in view while the page scrolls. A table wider than the page scrolls in its own box instead, both ways, and the header stays at the top of that. */
export function FigureTable({ label, head, over, tight, children }: { label: string; /** Many columns: less room around each. */ tight?: boolean; head: (name: string) => React.ReactNode; over?: (name: string) => React.ReactNode; children: (name: string) => React.ReactNode }) {
  const [x, setX] = useState(false);
  const [wide, setWide] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (!box.current || !table.current) return;
    const seen = new ResizeObserver(() => box.current && table.current && setWide(table.current.offsetWidth > box.current.clientWidth + 1));
    seen.observe(box.current);
    seen.observe(table.current);
    return () => seen.disconnect();
  }, []);
  const name = cn(nameCellOf({ x: wide && x, y: false }), "min-w-36 whitespace-nowrap");
  const top = cn(headRowOf("[&>th]:top-0"), "[&>th:first-child]:z-[3]");
  return (
    <div ref={box} className={cn(wide && "max-h-[calc(100dvh-190px)] min-h-72 overflow-auto rounded-large")} onScroll={(e) => setX(e.currentTarget.scrollLeft > 0)}>
      <table ref={table} aria-label={label} className={cn(dataTable, tight && "[&_:is(td,thead_button)]:px-2 [&_td:last-child]:px-0")}>
        <thead>
          {over && <tr className={top}>{over(name)}</tr>}
          <tr className={over ? cn(headRowOf("[&>th]:top-9"), "[&>th:first-child]:z-[3]") : top}>{head(name)}</tr>
        </thead>
        <tbody>{children(name)}</tbody>
      </table>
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

/** "52¢" of each $1, or "$1.20" from a dollar up. */
export const perDollar = (n: number) => (Math.round(n * 100) < 100 ? `${Math.max(0, Math.round(n * 100))}¢` : `$${n.toFixed(2)}`);
export const red = "text-(--color-text-danger)";

/** One of the cards on top of a dashboard: what it is, its number and a line under it. */
export function TopCard({ title, big, sub, aside, children }: { title: string; big?: React.ReactNode; sub?: React.ReactNode; aside?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section aria-label={title} className="kf-surface flex min-w-0 flex-col p-4 @4xl/top:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-body-md text-(--color-text-secondary)">{title}</h2>
        {aside && <span className={quiet}>{aside}</span>}
      </div>
      {big !== undefined && <p className="mt-0.5 text-[30px] leading-[42px] tracking-[-0.01em] whitespace-nowrap @4xl/top:text-[40px] @4xl/top:leading-[52px] text-(--color-text-primary) tabular-nums">{big}</p>}
      {sub && <div className="text-body-md text-(--color-text-secondary)">{sub}</div>}
      {children && <div className="mt-auto pt-6">{children}</div>}
    </section>
  );
}
/** The cards' row: side by side when there's room, by its own width, so it holds up beside an open panel. */
export function TopCards({ className, children }: { className: string; children: React.ReactNode }) {
  return <div className="@container/top"><div className={cn("grid gap-4", className)}>{children}</div></div>;
}

const SPLIT = ["bg-(--color-primary)", "bg-(--gray-1100)", "bg-(--gray-1000)", "bg-(--gray-900)", "bg-(--gray-700)"];
/** One amount split into its parts, on a thin bar with its key. The first part is the orange one. */
export function SplitBar({ parts }: { parts: { label: string; amount: number; /** Taken off. */ less?: boolean }[] }) {
  const all = parts.reduce((n, p) => n + Math.max(0, p.amount), 0) || 1;
  return (
    <>
      <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-circle">
        {parts.map((p, i) => <span key={p.label} className={SPLIT[i]} style={{ width: `${(Math.max(0, p.amount) / all) * 100}%` }} />)}
      </div>
      <dl className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-2">
        {parts.map((p, i) => (
          <div key={p.label}>
            <dt className={cn(quiet, "flex items-center gap-1.5 whitespace-nowrap")}><span aria-hidden className={cn("size-2 rounded-circle", SPLIT[i])} />{p.label}</dt>
            <dd className="text-body-md text-(--color-text-primary) tabular-nums">{usd(p.less ? -p.amount : p.amount)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export type Sort<K extends string> = { key: K; up: boolean };
/** A header that sorts its column. `low`: the first click puts the lowest first. */
export function SortHead<K extends string>({ k, label, sort, onSort, low, className }: { k: K; label: string; sort: Sort<K>; onSort: (s: Sort<K>) => void; low?: boolean; /** The names' column. */ className?: string }) {
  const on = sort.key === k;
  const Arrow = sort.up ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={on ? (sort.up ? "ascending" : "descending") : "none"} className={cn(className ?? num, "p-0 font-normal text-(--color-text-secondary)")}>
      <button type="button" onClick={() => onSort({ key: k, up: on ? !sort.up : !!low })} className={cn("inline-flex h-9 w-full items-center gap-1 px-3 hover:text-(--color-text-primary)", !className && "justify-end", on && "text-(--color-text-primary)", inset)}>
        {label}
        {on && <Arrow aria-hidden className="size-3.5" />}
      </button>
    </th>
  );
}

// ───────── Inside the side panel ─────────

/** What the panel is about: its number, and a line that explains it. */
export function PanelTop({ label, big, bad, sub, finding }: { label: string; big: string; bad?: boolean; sub?: string; /** The one thing to know. */ finding?: string }) {
  return (
    <div>
      <p className="text-body-md text-(--color-text-secondary)">{label}</p>
      <p className={cn("text-[42px] leading-[52px] tracking-[-0.01em] tabular-nums", bad ? red : "text-(--color-text-primary)")}>{big}</p>
      {sub && <p className="text-body-md text-(--color-text-secondary)">{sub}</p>}
      {finding && <p className="mt-5 text-body-lg text-(--color-text-primary)">{finding}</p>}
    </div>
  );
}
export function PanelGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="pb-1.5 text-body-md text-(--color-text-secondary)">{title}</h3>
      <div className="divide-y divide-(--color-border-default) border-t border-(--color-border-default)">{children}</div>
    </section>
  );
}
/** A label and its figure. With `children` it opens to show them. */
export function PanelRow({ label, value, sub, bad, children }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; bad?: boolean; children?: React.ReactNode }) {
  const line = (
    <>
      <span className="min-w-0 flex-1 text-body-md text-(--color-text-primary)">{label}{sub && <span className={cn("block", quiet)}>{sub}</span>}</span>
      <span className={cn("text-body-lg tabular-nums", bad ? red : "text-(--color-text-primary)")}>{value}</span>
    </>
  );
  if (!children) return <div className="flex min-h-13 items-center gap-3 py-2">{line}</div>;
  return (
    <details className="group/row">
      <summary className={cn("flex min-h-13 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden", inset)}>
        {line}
        <ChevronDown aria-hidden className="size-4 shrink-0 text-(--color-text-secondary) transition-transform duration-150 group-open/row:rotate-180" />
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}
/** The rows inside an opened one. */
export function Small({ rows }: { rows: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; bad?: boolean }[] }) {
  return (
    <dl className="space-y-1.5 rounded-medium bg-(--color-neutral-lightest) p-3 text-body-md">
      {rows.map((r, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3">
          <dt className="text-(--color-text-secondary)">{r.label}</dt>
          <dd className={cn("text-right tabular-nums", r.bad ? red : "text-(--color-text-primary)")}>{r.sub && <span className={cn(quiet, "mr-2")}>{r.sub}</span>}{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

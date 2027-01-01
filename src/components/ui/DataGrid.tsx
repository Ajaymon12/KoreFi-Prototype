"use client";
import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronRight, ChevronsUpDown, Copy, Download, FileText, ListFilter, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { saveBlob, xlsx } from "@/lib/xlsx";
import { Button } from "@/components/shadcn/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { AppName } from "./ReportTable";
import { Checkbox } from "./Checkbox";

// The data grid: a spreadsheet-like table for lists of records (orders, chargebacks, stock items). Read, select cells
// or whole rows, copy them, download Excel; never edit. Structure and rules: docs/data-grid-pattern.md.
// Sorting, search, totals, copy and Excel all read a column's `value`, never the text on screen.

export type GridValue = string | number | null;
/** `date` values are ISO days ("2026-12-12"); `money` is in dollars; `app` is the app's name. */
export type GridType = "text" | "id" | "app" | "date" | "money" | "count" | "source" | "tag";
export type GridColumn<T> = {
  key: string;
  header: string;
  type: GridType;
  value: (row: T) => GridValue;
  /** Starting width in px. */
  width: number;
  /** Lists the column's values under Filters. */
  filter?: boolean;
  /** Where an `id` opens (the delivery app). */
  href?: (row: T) => string | undefined;
};

type Props<T> = {
  label: string;
  /** One and many: ["order", "orders"]. */
  noun: [string, string];
  /** The first column identifies the record; it stays on the left. */
  columns: GridColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** The Excel file's name, without ".xlsx". */
  fileName: string;
  loading?: boolean;
  error?: string | null;
  /** Shown when there are no records at all. */
  empty: string;
  /** The open row's details (a DetailDrawer). Rows only open when this is given. */
  detail?: (row: T, nav: { onClose: () => void; onPrev?: () => void; onNext?: () => void }) => React.ReactNode;
};

type Cell = [row: string, col: number];
type Selection = { kind: "cells"; from: Cell; to: Cell } | { kind: "rows"; keys: string[]; last: string } | null;
type Sort = { key: string; dir: "desc" | "asc" } | null;

const NUM_W = 40;
const OPEN_W = 32;
const isFigure = (t: GridType) => t === "money" || t === "count";
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const figure = (t: GridType, n: number) => (t === "money" ? usd(n) : n.toLocaleString("en-US"));
const add = (ns: number[]) => Math.round(ns.reduce((s, n) => s + n, 0) * 100) / 100;

/** "Dec 12", with the year when it isn't this year. */
function dayText(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(d.getUTCFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
}
function shownText(type: GridType, v: GridValue) {
  if (v === null || v === "") return "–";
  if (typeof v === "number") return figure(type, v);
  return type === "date" ? dayText(v) : v;
}

/** What's copied: plain numbers and ISO dates. Text that could run as a formula gets an apostrophe in front. */
const copied = (v: GridValue) => (v === null ? "" : typeof v === "number" ? String(v) : /^[=+\-@]/.test(v) ? `'${v}` : v.replace(/[\t\r\n]+/g, " "));
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Puts a block on the clipboard as tab-separated text and as a table, so it pastes as separate cells. In the table, text
 *  is marked as text: Excel would turn an order ID like 12E45 into a number. */
async function copyBlock(block: GridValue[][]) {
  const text = block.map((r) => r.map(copied).join("\t")).join("\n");
  const asText = (v: GridValue) => typeof v === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(v);
  const table = `<table>${block.map((r) => `<tr>${r.map((v) => (asText(v) ? `<td style="mso-number-format:'\\@'">${html(copied(v))}</td>` : `<td>${copied(v)}</td>`)).join("")}</tr>`).join("")}</table>`;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([table], { type: "text/html" }) })]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

const EXCEL_WIDTH: Record<GridType, number> = { text: 20, id: 14, app: 13, date: 13, money: 13, count: 10, source: 20, tag: 30 };
function download<T>(name: string, columns: GridColumn<T>[], rows: T[], sheet: string) {
  const types = columns.map((c) => (c.type === "money" || c.type === "date" ? c.type : undefined));
  saveBlob(xlsx(sheet, columns.map((c) => c.header), rows.map((r) => columns.map((c) => c.value(r))), columns.map((c) => EXCEL_WIDTH[c.type]), { types, filter: true }), `${name}.xlsx`);
}

export function DataGrid<T>({ label, noun, columns, rows, rowKey, fileName, loading = false, error, empty, detail }: Props<T>) {
  const id = useId();
  const table = useRef<HTMLTableElement>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string[]>>({});
  const [sort, setSort] = useState<Sort>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [done, setDone] = useState<{ what: "selection" | string; failed?: boolean } | null>(null);
  const [scrolled, setScrolled] = useState({ x: false, y: false });
  const dragging = useRef(false);

  // ── What's on screen: search, then filters, then sort. ──
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter(
      (r) =>
        columns.every((c) => !filters[c.key]?.length || filters[c.key].includes(String(c.value(r) ?? ""))) &&
        (!q || columns.some((c) => `${shownText(c.type, c.value(r))} ${c.value(r) ?? ""}`.toLowerCase().includes(q))),
    );
    const by = sort && columns.find((c) => c.key === sort.key);
    if (!by) return list;
    const dir = sort.dir === "asc" ? 1 : -1;
    return list.sort((a, b) => {
      const [x, y] = [by.value(a), by.value(b)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // No value: last, both ways.
      return dir * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
    });
  }, [rows, columns, query, filters, sort]);
  const index = useMemo(() => new Map(shown.map((r, i) => [rowKey(r), i])), [shown, rowKey]);
  const filterCount = Object.values(filters).filter((v) => v.length).length;

  // ── The selection, as positions on screen. Rows that a search or filter hides drop out of it. ──
  const ticked = selection?.kind === "rows" ? selection.keys.filter((k) => index.has(k)) : [];
  const tickedSet = new Set(ticked);
  const block = (() => {
    if (selection?.kind !== "cells") return null;
    const [a, b] = [index.get(selection.from[0]), index.get(selection.to[0])];
    if (a === undefined || b === undefined) return null;
    const [c, d] = [selection.from[1], selection.to[1]];
    return { top: Math.min(a, b), bottom: Math.max(a, b), left: Math.min(c, d), right: Math.max(c, d), row: b, col: d };
  })();
  const picked = block
    ? { rows: shown.slice(block.top, block.bottom + 1), columns: columns.slice(block.left, block.right + 1) }
    : ticked.length
      ? { rows: shown.filter((r) => tickedSet.has(rowKey(r))), columns }
      : null;

  const summary = (() => {
    if (!picked) return null;
    if (!block) {
      const c = columns.find((x) => x.type === "money");
      const values = c ? picked.rows.map((r) => c.value(r)).filter((v): v is number => typeof v === "number") : [];
      return { title: `${picked.rows.length} ${picked.rows.length === 1 ? noun[0] : noun[1]} selected`, text: c && values.length ? `${c.header} ${figure(c.type, add(values))}` : "" };
    }
    const n = picked.rows.length * picked.columns.length;
    const type = picked.columns[0].type;
    const values = isFigure(type) && picked.columns.every((c) => c.type === type) ? picked.columns.flatMap((c) => picked.rows.map((r) => c.value(r))).filter((v): v is number => typeof v === "number") : [];
    const total = add(values);
    return { title: `${n} ${n === 1 ? "cell" : "cells"} selected`, text: values.length > 1 ? `Sum ${figure(type, total)} · Average ${figure(type, Math.round((total / values.length) * 100) / 100)}` : "" };
  })();

  // ── Actions ──
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 1500);
    return () => clearTimeout(t);
  }, [done]);
  const copy = (what: string, cells: GridValue[][]) => copyBlock(cells).then(() => setDone({ what }), () => setDone({ what, failed: true }));
  const copyPicked = () => {
    if (!picked) return;
    const body = picked.rows.map((r) => picked.columns.map((c) => c.value(r)));
    void copy("selection", block ? body : [picked.columns.map((c) => c.header), ...body]);
  };
  const close = () => {
    setOpenKey(null);
    document.getElementById(id)?.focus({ preventScroll: true });
  };

  const tick = (key: string, range: boolean) =>
    setSelection((s) => {
      const was = s?.kind === "rows" ? s : { kind: "rows" as const, keys: [], last: key };
      const [a, b] = [index.get(was.last), index.get(key)!];
      if (range && a !== undefined) {
        const between = shown.slice(Math.min(a, b), Math.max(a, b) + 1).map(rowKey);
        return { kind: "rows", keys: [...new Set([...was.keys, ...between])], last: key };
      }
      const keys = was.keys.includes(key) ? was.keys.filter((k) => k !== key) : [...was.keys, key];
      return keys.length ? { kind: "rows", keys, last: key } : null;
    });
  const onSort = (key: string) => {
    setSelection((s) => (s?.kind === "rows" ? s : null)); // A block of cells means nothing once the rows move.
    setSort((s) => (s?.key !== key ? { key, dir: "desc" } : s.dir === "desc" ? { key, dir: "asc" } : null));
  };

  useEffect(() => {
    const stop = () => (dragging.current = false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  const cellId = (r: number, c: number) => `${id}-${r}-${c}`;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== table.current || !shown.length) return; // Header buttons keep their own keys.
    const mod = e.metaKey || e.ctrlKey;
    const last = selection?.kind === "rows" ? index.get(selection.last) : undefined;
    const at = block ? [block.row, block.col] : last !== undefined ? [last, 0] : null;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) {
      e.preventDefault();
      const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
      const jump = mod ? Math.max(shown.length, columns.length) : 1;
      const [r, c] = at ? [clamp(at[0] + step[0] * jump, shown.length - 1), clamp(at[1] + step[1] * jump, columns.length - 1)] : [0, 0];
      const to: Cell = [rowKey(shown[r]), c];
      setSelection((s) => ({ kind: "cells", from: e.shiftKey && s?.kind === "cells" ? s.from : to, to }));
      document.getElementById(cellId(r, c))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (e.key.toLowerCase() === "c" && mod && picked) {
      e.preventDefault();
      copyPicked();
    } else if (e.key === " " && e.shiftKey && at) {
      e.preventDefault();
      tick(rowKey(shown[at[0]]), false);
    } else if (e.key === "Enter" && at && detail) {
      e.preventDefault();
      setOpenKey(rowKey(shown[at[0]]));
    } else if (e.key === "Escape" && !openKey) setSelection(null); // With the panel open, Escape closes that first.
  };

  // ── Looks ──
  const base = "border-r border-b border-(--color-border-default)";
  const numCell = "sticky left-0 z-[2] p-0 text-center";
  const pinned = cn("sticky left-10 z-[2]", scrolled.x && "shadow-[6px_0_8px_-6px_rgb(0_0_0/0.18)]");
  const tint = "bg-[color-mix(in_srgb,var(--color-primary)_8%,var(--color-background-secondary))] dark:bg-[color-mix(in_srgb,var(--color-primary)_18%,var(--color-background-secondary))]";
  const plain = "bg-(--color-background-secondary) group-hover/row:bg-(--color-neutral-lightest)";
  const outline = (r: number, c: number) => {
    if (!block || r < block.top || r > block.bottom || c < block.left || c > block.right) return undefined;
    const edges = [r === block.top && "inset 0 1.5px", r === block.bottom && "inset 0 -1.5px", c === block.left && "inset 1.5px 0", c === block.right && "inset -1.5px 0"].filter(Boolean);
    return edges.map((x) => `${x} 0 var(--color-primary)`).join(", ") || "none";
  };
  const width = NUM_W + columns.reduce((s, c) => s + c.width, 0) + (detail ? OPEN_W : 0);
  const span = columns.length + 1 + (detail ? 1 : 0);
  const openAt = openKey === null ? undefined : index.get(openKey);
  const filterable = columns.filter((c) => c.filter);
  const message = error ?? (rows.length ? `No ${noun[1]} match.` : empty);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex h-8 w-[220px] max-w-full items-center gap-2 rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) px-2.5 focus-within:border-(--color-focus-primary)">
          <Search aria-hidden className="size-3.5 shrink-0 text-(--color-text-secondary)" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${noun[1]}`} aria-label={`Search ${noun[1]}`} className="min-w-0 flex-1 bg-transparent text-body-md text-(--color-text-primary) outline-none placeholder:text-(--color-text-secondary)" />
        </label>
        {filterable.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={!rows.length}>
                <ListFilter aria-hidden />
                {filterCount ? `Filters · ${filterCount}` : "Filters"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {filterable.map((c, i) => (
                <Fragment key={c.key}>
                  {i > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuLabel>{c.header}</DropdownMenuLabel>
                  {[...new Set(rows.map((r) => String(c.value(r) ?? "")))].sort().map((v) => {
                    const on = !!filters[c.key]?.includes(v);
                    return (
                      <DropdownMenuCheckboxItem key={v} checked={on} onSelect={(e) => e.preventDefault()} onCheckedChange={() => setFilters((f) => ({ ...f, [c.key]: on ? f[c.key].filter((x) => x !== v) : [...(f[c.key] ?? []), v] }))}>
                        {v ? shownText(c.type, v) : "–"}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                </Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {filterCount > 0 && (
          <Button variant="ghost" onClick={() => setFilters({})}>
            Clear filters
          </Button>
        )}
        <Button variant="outline" className="ml-auto" disabled={!shown.length || loading} onClick={() => download(fileName, columns, shown, label)}>
          <Download aria-hidden />
          Download Excel
        </Button>
      </div>

      {/* Tabbing in shows a ring until a cell is selected; then the cell's own outline says where you are. */}
      <div className={cn("overflow-hidden rounded-large border border-(--color-border-default) bg-(--color-background-secondary)", !selection && "has-[table:focus-visible]:border-(--color-focus-primary)")}>
        <div
          onScroll={(e) => {
            const [x, y] = [e.currentTarget.scrollLeft > 0, e.currentTarget.scrollTop > 0];
            if (x !== scrolled.x || y !== scrolled.y) setScrolled({ x, y });
          }}
          className="max-h-[min(640px,75vh)] overflow-auto overscroll-x-contain"
        >
          <table
            ref={table}
            id={id}
            role="grid"
            aria-label={label}
            aria-rowcount={shown.length + 1}
            aria-multiselectable
            aria-busy={loading}
            aria-activedescendant={block ? cellId(block.row, block.col) : undefined}
            tabIndex={0}
            onKeyDown={onKeyDown}
            style={{ minWidth: width }}
            className="w-full table-fixed border-separate border-spacing-0 text-body-md text-(--color-text-primary) tabular-nums outline-none"
          >
            <colgroup>
              <col style={{ width: NUM_W }} />
              {columns.map((c) => (
                <col key={c.key} style={{ width: c.width }} />
              ))}
              {detail && <col style={{ width: OPEN_W }} />}
            </colgroup>
            <thead className={cn("sticky top-0 z-[3] text-body-sm text-(--color-text-tertiary)", scrolled.y && "shadow-[0_6px_8px_-6px_rgb(0_0_0/0.18)]")}>
              <tr className="h-9">
                <th scope="col" className={cn(base, numCell, "bg-(--color-neutral-lightest)")}>
                  <Checkbox
                    aria-label={`Select all ${noun[1]}`}
                    disabled={!shown.length}
                    checked={!!shown.length && ticked.length === shown.length}
                    mixed={ticked.length > 0 && ticked.length < shown.length}
                    onChange={() => setSelection(ticked.length === shown.length ? null : { kind: "rows", keys: shown.map(rowKey), last: rowKey(shown[0]) })}
                    className="align-middle"
                  />
                </th>
                {columns.map((c, i) => {
                  const on = sort?.key === c.key;
                  const Icon = !on ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
                  return (
                    <th key={c.key} scope="col" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={cn(base, "bg-(--color-neutral-lightest) p-0 font-normal", i === 0 && pinned, i === columns.length - 1 && "border-r-0")}>
                      <button type="button" onClick={() => onSort(c.key)} className={cn("flex h-[35px] w-full items-center gap-2 px-3 whitespace-nowrap outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)", isFigure(c.type) ? "justify-end" : "justify-between", on && "text-(--color-text-primary)")}>
                        <span className="truncate">{c.header}</span>
                        <Icon aria-hidden className={cn("size-3 shrink-0", on && "text-(--color-primary)")} />
                      </button>
                    </th>
                  );
                })}
                {detail && (
                  <th scope="col" className="sticky right-0 z-[2] border-b border-l border-(--color-border-default) bg-(--color-neutral-lightest) p-0">
                    <span className="sr-only">Details</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="select-none">
              {loading && !rows.length
                ? Array.from({ length: 6 }, (_, r) => (
                    <tr key={r} className="h-10">
                      <td colSpan={span} className="border-b border-(--color-border-default) px-3">
                        <span className="block h-2.5 rounded-circle bg-(--color-neutral-light) motion-safe:animate-pulse" style={{ width: `${70 - ((r * 17) % 30)}%` }} />
                      </td>
                    </tr>
                  ))
                : !shown.length && (
                    <tr>
                      <td colSpan={span} className="h-28 px-4 text-center text-(--color-text-secondary)">
                        {message}
                      </td>
                    </tr>
                  )}
              {shown.map((row, r) => {
                const key = rowKey(row);
                const on = tickedSet.has(key);
                const open = openKey === key;
                const bg = on || open ? tint : plain;
                return (
                  <tr key={key} aria-rowindex={r + 2} aria-selected={on} className="group/row h-10">
                    <td onClick={(e) => (tick(key, e.shiftKey), table.current?.focus({ preventScroll: true }))} className={cn(base, numCell, bg, "cursor-pointer text-body-sm text-(--color-text-tertiary)")}>
                      <span className={cn("group-hover/row:hidden", on && "hidden")}>{r + 1}</span>
                      <Checkbox tabIndex={-1} aria-label={`Select ${noun[0]} ${shownText(columns[0].type, columns[0].value(row))}`} checked={on} readOnly className={cn("pointer-events-none align-middle", !on && "hidden group-hover/row:inline-grid")} />
                    </td>
                    {columns.map((c, i) => {
                      const v = c.value(row);
                      const inBlock = outline(r, i);
                      const text = shownText(c.type, v);
                      const copyKey = `${key}|${c.key}`;
                      return (
                        <td
                          key={c.key}
                          id={cellId(r, i)}
                          role="gridcell"
                          aria-selected={!!inBlock}
                          style={{ boxShadow: inBlock }}
                          onPointerDown={(e) => {
                            if (e.pointerType === "touch" || e.button !== 0) return;
                            table.current?.focus({ preventScroll: true });
                            dragging.current = true;
                            const to: Cell = [key, i];
                            setSelection((s) => ({ kind: "cells", from: e.shiftKey && s?.kind === "cells" ? s.from : to, to }));
                          }}
                          onMouseDown={(e) => !(e.target as Element).closest("a") && e.preventDefault()} // Keeps the focus on the grid, and the text unselected.
                          onPointerEnter={() => dragging.current && setSelection((s) => (s?.kind === "cells" ? { ...s, to: [key, i] } : s))}
                          // On a phone there are no ranges: a tap opens the row.
                          onClick={(e) => (e.nativeEvent as PointerEvent).pointerType === "touch" && detail && setOpenKey(key)}
                          className={cn(base, "group/cell relative scroll-mt-9 scroll-mb-10 scroll-mr-8 scroll-ml-[172px] cursor-default overflow-hidden px-3", inBlock ? tint : bg, i === 0 && pinned, isFigure(c.type) && "text-right", i === columns.length - 1 && "border-r-0")}
                        >
                          <CellView type={c.type} text={text} title={v === null ? undefined : text} href={c.href?.(row)} blank={v === null} />
                          {v !== null && (
                            <button
                              type="button"
                              tabIndex={-1}
                              aria-label={`Copy ${text}`}
                              title="Copy"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                table.current?.focus({ preventScroll: true });
                              }}
                              onMouseDown={(e) => e.preventDefault()} // The keyboard stays with the grid.
                              onClick={(e) => (e.stopPropagation(), void copy(copyKey, [[v]]))}
                              className={cn("absolute top-1/2 hidden size-6 -translate-y-1/2 place-items-center rounded-small border border-(--color-border-default) bg-(--color-background-secondary) text-(--color-text-secondary) hover:text-(--color-text-primary) group-hover/cell:grid [&_svg]:size-3 [@media(hover:none)]:!hidden", isFigure(c.type) ? "left-2" : "right-2")}
                            >
                              {done?.what === copyKey && !done.failed ? <Check aria-hidden /> : <Copy aria-hidden />}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    {detail && (
                      <td className={cn("sticky right-0 z-[2] border-b border-l border-(--color-border-default) p-0", bg)}>
                        <button type="button" tabIndex={-1} aria-label={`Open ${noun[0]} ${shownText(columns[0].type, columns[0].value(row))}`} onClick={() => setOpenKey(open ? null : key)} className={cn("grid h-[39px] w-full place-items-center hover:text-(--color-text-primary)", open ? "text-(--color-text-primary)" : "text-(--color-text-tertiary)")}>
                          <ChevronRight aria-hidden className="size-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="sticky bottom-0 z-[3] font-medium">
                <tr className="h-10 [&>td]:border-t [&>td]:border-(--color-border-default) [&>td]:bg-(--color-neutral-lightest)">
                  <td colSpan={2} className="sticky left-0 px-3 whitespace-nowrap">
                    {shown.length} {shown.length === 1 ? noun[0] : noun[1]}
                  </td>
                  {columns.slice(1).map((c) => {
                    const values = isFigure(c.type) ? shown.map((r) => c.value(r)).filter((v): v is number => typeof v === "number") : [];
                    return (
                      <td key={c.key} className="px-3 text-right">
                        {isFigure(c.type) && (values.length ? figure(c.type, add(values)) : "–")}
                      </td>
                    );
                  })}
                  {detail && <td className="sticky right-0 z-[1]" />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* The bar's place is kept, so selecting doesn't move the page; it stays in view while the grid is. */}
      <div className="pointer-events-none sticky bottom-3 z-[5] flex h-15 items-end justify-center">
        <span aria-live="polite" className="sr-only">
          {done ? (done.failed ? "Couldn't copy" : "Copied") : summary ? `${summary.title}. ${summary.text}` : ""}
        </span>
        {summary && picked && (
          <div role="toolbar" aria-label="Selection" className="pointer-events-auto flex max-w-full items-center gap-2 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) py-2 pr-2 pl-4 shadow-[0_8px_24px_rgb(0_0_0/0.12)] motion-safe:animate-page-in">
            <span className="text-body-md font-medium whitespace-nowrap text-(--color-text-primary)">{summary.title}</span>
            {summary.text && <span className="mr-1 truncate text-body-md text-(--color-text-secondary) tabular-nums max-sm:hidden">{summary.text}</span>}
            <Button variant="outline" onClick={copyPicked}>
              {done?.what === "selection" && !done.failed ? <Check aria-hidden /> : <Copy aria-hidden />}
              {done?.what !== "selection" ? "Copy" : done.failed ? "Couldn't copy" : "Copied"}
            </Button>
            <Button variant="outline" onClick={() => download(`${fileName}-selected`, picked.columns, picked.rows, label)}>
              <Download aria-hidden />
              <span className="max-sm:hidden">Download Excel</span>
              <span className="sm:hidden">Excel</span>
            </Button>
            <Button variant="ghost" size="icon" aria-label="Clear the selection" onClick={() => setSelection(null)}>
              <X aria-hidden />
            </Button>
          </div>
        )}
      </div>

      {detail &&
        openAt !== undefined &&
        detail(shown[openAt], {
          onClose: close,
          onPrev: openAt > 0 ? () => setOpenKey(rowKey(shown[openAt - 1])) : undefined,
          onNext: openAt < shown.length - 1 ? () => setOpenKey(rowKey(shown[openAt + 1])) : undefined,
        })}
    </div>
  );
}

function CellView({ type, text, title, href, blank }: { type: GridType; text: string; title?: string; href?: string; blank: boolean }) {
  if (blank) return <span className="text-(--color-text-tertiary)">{text}</span>;
  if (type === "tag")
    return (
      <span title={title} className="inline-block max-w-full truncate rounded-circle bg-(--color-neutral-light) px-2.5 py-0.5 align-middle text-body-sm text-(--color-text-secondary)">
        {text}
      </span>
    );
  if (type === "app")
    return (
      <span title={title} className="flex overflow-hidden whitespace-nowrap [&_img]:size-4 [&>span]:gap-1.5">
        <AppName source={text.toLowerCase().replace(/\s/g, "")} name={text} />
      </span>
    );
  if (type === "source")
    return (
      <span title={title} className="flex items-center gap-1.5 text-(--color-text-secondary)">
        <FileText aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{text}</span>
      </span>
    );
  if (href)
    return (
      <span className="block truncate">
        <a href={href} target="_blank" rel="noreferrer" tabIndex={-1} title={title} draggable={false} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} className="underline underline-offset-2 hover:opacity-70">
          {text}
        </a>
      </span>
    );
  return (
    <span title={title} className="block truncate">
      {text}
    </span>
  );
}

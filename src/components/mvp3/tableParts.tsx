"use client";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { inset } from "./pageParts";

// The data grid's look, shared by the workspace's tables (rules: docs/data-grid-pattern.md): a 36px tinted header
// with small grey labels, 40px rows, one line per cell, 1px lines between columns and rows.

export const headRow = "h-9 border-b border-(--color-border-default) bg-(--color-neutral-lightest) text-body-sm text-(--color-text-tertiary)";
export const bodyRow = "h-10 border-b border-(--color-border-default) last:border-b-0";
/** Side padding, and the line on a cell's right (none on the last column). */
export const cellPad = "px-3 border-r border-(--color-border-default) last:border-r-0";

export type Sort<K extends string> = { key: K; dir: "asc" | "desc" };

/** A sortable column's label: grey with a quiet up/down icon, dark with an orange arrow while it sorts the table. */
export function SortLabel<K extends string>({ k, label, sort, onSort }: { k: K; label: string; sort: Sort<K> | null; onSort: (k: K) => void }) {
  const on = sort?.key === k;
  const Icon = !on ? ChevronsUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button type="button" onClick={() => onSort(k)} className={cn("flex h-full w-full items-center justify-between gap-2 px-3 text-left hover:text-(--color-text-primary)", inset, on && "text-(--color-text-primary)")}>
      <span className="truncate">{label}</span>
      <Icon aria-hidden className={cn("size-3 shrink-0", on && "text-(--color-primary)")} />
    </button>
  );
}

"use client";
// The P&L page's parts, shared with other reports laid out the same way (components/moncafe/ScheduleDashboard): a search
// box, cards in a grey tray, and a dense grid table whose lines open into parts. The pattern: docs/pnl-table-pattern.md
import { useRef, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { cn } from "@/lib/utils";

/** Which way a report's scroll box has moved, for the table's shadows: sideways at all, or down past the table's top. */
export function useScrolled() {
  const [scrolled, setScrolled] = useState({ x: false, y: false });
  const table = useRef<HTMLElement>(null);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const x = e.currentTarget.scrollLeft > 0;
    const y = e.currentTarget.scrollTop > (table.current?.offsetTop ?? 0);
    if (x !== scrolled.x || y !== scrolled.y) setScrolled({ x, y });
  };
  return { scrolled, table, onScroll };
}

export function SearchBox({ value, onChange, label, placeholder = "Search..." }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  return (
    <label className="hidden h-8 w-[180px] max-w-full items-center gap-2 rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) px-2.5 focus-within:border-(--color-focus-primary) md:flex">
      <Search aria-hidden className="size-3.5 shrink-0 text-(--color-text-secondary)" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className="min-w-0 flex-1 bg-transparent text-body-md text-(--color-text-primary) outline-none placeholder:text-(--color-text-secondary)" />
    </label>
  );
}

// ───────────────────────── Cards ─────────────────────────

export const reportCard = {
  /* Each card draws its top and left line; the tray hides the outer ones, so cards divide whether they stack or sit in a row. */
  card: "-mt-px -ml-px flex min-w-0 flex-col gap-4 border-t border-l border-(--color-border-default) p-5 @4xl/cards:flex-1 @4xl/cards:basis-0",
  title: "text-body-md text-(--color-text-secondary)",
  sub: "text-body-sm text-(--color-text-secondary)",
  big: "text-[26px] leading-8 font-normal tabular-nums",
};

/** One box the cards sit in, divided by thin lines (Master file › Figure group). Laid out by its own width, not the window's, so it holds up beside a docked drawer. */
export function CardTray({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="@container/cards">
      <div className="kf-surface overflow-hidden">
        <div className={cn("flex flex-col @4xl/cards:flex-row", className)}>{children}</div>
      </div>
    </section>
  );
}

/** One outlet in a card's list: its name, a bar (`share` of the longest, 0 to 1) and its figure. */
export function BarRow({ name, share, value, bad }: { name: string; share: number; value: string; bad?: boolean }) {
  return (
    <li className="grid grid-cols-[minmax(0,110px)_1fr_44px] items-center gap-x-3 text-body-sm">
      <span className="truncate text-(--color-text-primary)">{name}</span>
      <span className="h-1.5 rounded-circle bg-(--gray-300)">
        <span className={cn("block h-full rounded-circle", bad ? "bg-(--red-600)" : "bg-(--gray-600)")} style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%`, minWidth: share > 0 ? 4 : 0 }} />
      </span>
      <span className="text-right text-(--color-text-primary) tabular-nums">{value}</span>
    </li>
  );
}

// ───────────────────────── Grid table ─────────────────────────

type Scrolled = { x: boolean; y: boolean };

/** The table draws the top and left line; every cell draws its right and bottom one. */
export const gridTable = "w-full border-separate border-spacing-0 border-t border-l border-(--gray-400) text-body-md";
/** The same table as the Master file draws it: every report but the P&L, which keeps its own look. */
export const dataTable = "kf-table text-body-md";
export const grid = "border-r border-b border-(--gray-400)";
export const rowCls = "group/row transition-colors hover:bg-(--gray-200)";
/** Subtotals sit on a faint grey row. */
export const strongRow = "bg-(--gray-200) [&>th]:bg-(--gray-200) hover:bg-(--gray-300) [&>th]:group-hover/row:bg-(--gray-300)";
/** A tinted cell: green, or red where it needs a look. */
export const good = "bg-(--green-200) group-hover/row:bg-(--green-300)";
export const bad = "bg-(--red-200) group-hover/row:bg-(--red-300)";

/** Once the figures scroll under the names, a soft shadow off the names' right edge. */
export const edgeOf = (scrolled?: Scrolled) => scrolled?.x && "after:pointer-events-none after:absolute after:inset-y-0 after:-right-2 after:w-2 after:bg-linear-to-r after:from-black/[0.07] after:to-transparent";
/** A row's name: it stays put while the figures scroll sideways. */
export const nameCellOf = (scrolled?: Scrolled) => cn(grid, "sticky left-0 z-[1] bg-(--color-background-secondary) group-hover/row:bg-(--gray-200)", edgeOf(scrolled), "h-11 px-3 text-left align-middle font-normal text-(--color-text-primary)");
/** The grey header row. `top` pins it to the scroll box; once the lines scroll under it, a soft shadow below it. */
export const headRowOf = (top: string | false, scrolled?: Scrolled) =>
  cn(
    "text-body-sm text-(--color-text-secondary) [&>th]:h-[42px] [&>th]:bg-(--gray-200)",
    top && cn("[&>th]:sticky [&>th]:z-[2]", top),
    scrolled?.y && "[&>th]:before:pointer-events-none [&>th]:before:absolute [&>th]:before:inset-x-0 [&>th]:before:-bottom-2 [&>th]:before:h-2 [&>th]:before:bg-linear-to-b [&>th]:before:from-black/[0.07] [&>th]:before:to-transparent",
  );

/** The first header cell: what the rows are, and Expand all. */
export function RowsHead({ icon, label, onExpand, allOpen }: { icon: React.ReactNode; label: string; onExpand?: () => void; allOpen?: boolean }) {
  return (
    <span className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {icon}
        {label}
      </span>
      {onExpand && (
        <button type="button" onClick={onExpand} className="h-6 shrink-0 rounded-small px-1.5 text-(--color-text-clickable) outline-none hover:bg-(--color-neutral-lightest) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      )}
    </span>
  );
}

/** A line's name: the expand chevron (or its space), the name and its ⓘ, then anything at the end. */
export function LineName({ label, info, strong, child, toggle, end }: { label: string; info?: React.ReactNode; strong?: boolean; child?: boolean; toggle?: { open: boolean; onToggle: () => void }; end?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1">
      {child ? null : toggle ? (
        <button
          type="button"
          aria-expanded={toggle.open}
          aria-label={`${toggle.open ? "Hide" : "Show"} detail for ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            toggle.onToggle();
          }}
          className="-ml-1 grid size-5 shrink-0 place-items-center rounded-small text-(--color-text-tertiary) outline-none hover:bg-(--color-neutral-light) hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)"
        >
          <ChevronRight aria-hidden className={cn("size-3.5 transition-transform duration-150", toggle.open && "rotate-90")} />
        </button>
      ) : (
        <span aria-hidden className="-ml-1 w-5 shrink-0" />
      )}
      <span className={cn("min-w-0 flex-1 truncate", strong && "font-medium", child && "text-(--color-text-secondary)")}>
        {label}
        {info}
      </span>
      {end}
    </div>
  );
}

/** Down from the parent's chevron: the cell's full height and across the row line, so it runs unbroken; the last part's
 *  stops at its middle, with a tick into it. */
export function TreeGuide({ last }: { last: boolean }) {
  return (
    <>
      <span aria-hidden className={cn("absolute -top-px left-[17px] w-px bg-(--gray-600)", last ? "h-[calc(50%+1px)]" : "-bottom-px")} />
      <span aria-hidden className="absolute top-1/2 left-[17px] h-px w-4 bg-(--gray-600)" />
    </>
  );
}

/** A thin section row: what the lines below are, and where they come from. */
export function SectionRow({ span, title, end }: { span: number; title: React.ReactNode; end?: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={span} className={cn(grid, "h-11 bg-(--color-background-secondary) px-3")}>
        <div className="sticky left-3 flex w-fit max-w-[calc(100vw-48px)] items-center gap-3 text-body-sm text-(--color-text-secondary)">
          {title}
          {end}
        </div>
      </td>
    </tr>
  );
}

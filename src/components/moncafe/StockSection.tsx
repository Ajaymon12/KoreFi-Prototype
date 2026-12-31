"use client";
// My restaurant → Stock (Figma "My restaurant / Stock"): what the restaurant counts as a table, and beside it one item's
// numbers at the chosen outlet and who sells it. The records and their rules are in lib/moncafe/stockBook.
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsUpDown, Download, ListFilter, Pencil, Plus, Search, Store, Trash2 } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Input } from "@/components/shadcn/input";
import { Skeleton } from "@/components/shadcn/skeleton";
import { CountTabs } from "@/components/ui/CountTabs";
import { DetailDrawer, roundBtn } from "@/components/ui/DetailDrawer";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { amount, atOutlet, COUNT_TEXT, dollars, find, NOT_SET, orderedIn, passes, priceInDoubt, priceText, sorted, supplierText, toCheck, usual, type Column, type Filters, type StockBook, type StockChange, type StockEntry } from "@/lib/moncafe/stockBook";
import { saveBlob, xlsx, type Cell } from "@/lib/xlsx";
import { cn } from "@/lib/utils";
import { Ask } from "./Ask";
import { Picture } from "./DishView";
import { SetupNotice } from "./parts";
import { StockForm, type StockFormState } from "./StockForm";
import { StockView } from "./StockView";

const ALL = "all";
const FORM = "stock-item-form";
type Open = { id: string; editing: boolean } | { adding: true } | null;

/** The section's table and its "Add item" button, for SectionPage. `outlets`: the restaurant's, in its own order. */
export function useStockSection(say: (toast: string) => void, outlets: string[]): { action: React.ReactNode; content: React.ReactNode } {
  const { data: book, error, setData } = useMc(() => mc.stockList(), "", "stock-list");
  const me = useMe();
  const editor = !!me && allows(me, "editor");
  const here = useSearchParams().get("section") === "stock";
  const [open, setOpen] = useState<Open>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Unsaved edits: leaving them asks first. `then` is what they were doing.
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ then: () => void } | null>(null);
  const [removing, setRemoving] = useState<StockEntry | null>(null);
  const settle = useCallback((then: () => void) => (dirty ? setLeaving({ then }) : then()), [dirty]);
  const go = useCallback((to: Open) => settle(() => setOpen(to)), [settle]);
  // Starts at an outlet that has numbers, not one that would show "Not set" down the page.
  const known = outlets.filter((o) => book?.items.some((i) => i.at[o]));
  const outlet = picked ?? known[0] ?? outlets[0] ?? "Your restaurant";

  const change = async (c: StockChange, toast: string, then: Open) => {
    setData(await mc.changeStock(c));
    setDirty(false);
    setOpen(then);
    say(toast);
  };

  return {
    action: editor && book && (
      <Button className="shrink-0" onClick={() => go({ adding: true })}>
        <Plus aria-hidden />
        Add item
      </Button>
    ),
    content: error ? (
      <SetupNotice error={error.message} />
    ) : !book ? (
      <Skeleton className="h-96 w-full" />
    ) : (
      <>
        <Table book={book} open={open} onOpen={go} outlet={outlet} outlets={outlets} onOutlet={(o) => settle(() => (setPicked(o), setOpen(open && "id" in open ? { id: open.id, editing: false } : null)))}>
          {(shown) => <Panel key={open && "id" in open ? `${open.id}${open.editing}${outlet}` : "new"} {...{ book, shown, open, here, editor, outlet, outlets, go, change, setDirty }} onRemove={setRemoving} />}
        </Table>
        {leaving && (
          <Ask
            title="Discard your changes?"
            text="What you changed here hasn’t been saved."
            keep="Keep editing"
            act="Discard"
            onClose={() => setLeaving(null)}
            onAct={async () => {
              setDirty(false);
              leaving.then();
            }}
          />
        )}
        {removing && <Ask title={`Delete ${removing.name}?`} text="It comes off the stock list at every outlet, with its minimums and suppliers. Menu items that use it don’t change." keep="Cancel" act="Delete" onClose={() => setRemoving(null)} onAct={() => change({ remove: removing.id }, `${removing.name} deleted`, null)} />}
      </>
    ),
  };
}

// ───────────────────────── The list ─────────────────────────

function download(items: StockEntry[], outlet: string) {
  const rows = items.map((i): Cell[] => {
    const [a, s] = [atOutlet(i, outlet), usual(i)];
    return [i.section, i.name, a.place ?? null, COUNT_TEXT[a.count].replace("’", "'"), a.min ?? null, a.most ?? null, a.unit, a.holds ?? null, supplierText(i), s?.size ?? null, orderedIn(i), s?.price ?? null, toCheck(i) ? i.sellers.flatMap((x) => x.checks ?? []).map((c) => c.text.replace(/’/g, "'")).join(" ") : null];
  });
  const head = ["Section", "Item", "Kept in", "Counted", "Minimum", "Most that fits", "Unit", "Each one holds", "Supplier", "Comes in", "Ordered in", "Price", "To check"];
  saveBlob(xlsx("Stock", head, rows, [18, 30, 14, 14, 10, 14, 10, 14, 18, 14, 14, 10, 60], { filter: true, types: head.map((h) => (h === "Price" ? "money" : undefined)) as never }), `Stock, ${outlet}.xlsx`);
}

const HEADS: { key: Column; label: string; /** Hidden while the panel is open and on phones. */ wide?: boolean; className?: string }[] = [
  { key: "name", label: "Item" },
  { key: "place", label: "Kept in", wide: true },
  { key: "supplier", label: "Supplier", wide: true },
  { key: "min", label: "Minimum" },
  { key: "ordered", label: "Ordered in", wide: true },
  { key: "price", label: "Price", className: "text-right" },
];

function Table({ book, open, onOpen, outlet, outlets, onOutlet, children }: { book: StockBook; open: Open; onOpen: (o: Open) => void; outlet: string; outlets: string[]; onOutlet: (o: string) => void; children: (shown: StockEntry[]) => React.ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({});
  const [sort, setSort] = useState<{ by: Column; dir: "asc" | "desc" } | null>(null);
  const searching = !!query.trim();
  // A search looks through all the stock, so it shows under All; clearing it goes back to the tab they were on.
  const tab = searching ? ALL : picked && (picked === ALL || book.sections.includes(picked)) ? picked : (book.sections[0] ?? ALL);
  const inTab = (searching ? find(book, query, outlet) : book.items).filter((i) => (tab === ALL || i.section === tab) && passes(i, filters, outlet));
  const shown = sort ? sorted(inTab, sort.by, sort.dir, outlet) : inTab;
  const openId = open && "id" in open ? open.id : null;
  const checks = shown.filter(priceInDoubt).length;
  const count = (s: string) => ({ count: book.items.filter((i) => s === ALL || i.section === s).length });
  const cell = "border-r border-b px-3 text-left font-normal";
  const unset = <span className="text-(--color-text-secondary)">{NOT_SET}</span>;
  return (
    <div className="@container">
      <CountTabs label="Stock sections" value={tab} onChange={(t) => (setPicked(t), setQuery(""))} tabs={[...book.sections.map((s) => ({ key: s, label: s, ...count(s) })), { key: ALL, label: "All", ...count(ALL) }]} />
      <div className="mt-5 mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-40 @3xl:max-w-70">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--color-text-secondary)" />
          <Input type="search" aria-label="Search all stock" placeholder="Search stock" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        {outlets.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" aria-label={`Outlet: ${outlet}`}>
                <Store aria-hidden />
                <span className="max-w-40 truncate">{outlet}</span>
                <ChevronDown aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={outlet} onValueChange={onOutlet}>
                {outlets.map((o) => <DropdownMenuRadioItem key={o} value={o}>{o}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <FilterMenu book={book} outlet={outlet} filters={filters} onChange={setFilters} />
        <Button variant="outline" className="ml-auto @max-3xl:hidden" onClick={() => download(shown, outlet)}>
          <Download aria-hidden />
          Download Excel
        </Button>
      </div>
      {shown.length ? (
        <table className="kf-table text-body-md text-(--color-text-primary)">
          <thead className="text-body-sm text-(--color-text-secondary)">
            <tr>
              <th className={cn(cell, "w-11 @max-sm:hidden")}><span className="sr-only">Number</span></th>
              {HEADS.map((h) => {
                const dir = sort?.by === h.key ? sort.dir : null;
                const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
                return (
                  <th key={h.key} scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className={cn(cell, "p-0", h.wide && "@max-3xl:hidden", h.key === "name" && "@max-sm:rounded-tl-[11px]")}>
                    <button type="button" onClick={() => setSort(dir === "desc" ? null : { by: h.key, dir: dir === "asc" ? "desc" : "asc" })} className={cn("flex h-9 w-full items-center gap-2 px-3 whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)", h.key === "price" ? "justify-end" : "justify-between")}>
                      {h.label}
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                    </button>
                  </th>
                );
              })}
              <th className={cn(cell, "w-10")}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i, n) => {
              const [a, s] = [atOutlet(i, outlet), usual(i)];
              return (
                <tr key={i.id} onClick={() => onOpen({ id: i.id, editing: false })} className={cn("cursor-pointer transition-colors", i.id === openId ? "bg-(--brand-300)" : "hover:bg-(--color-neutral-lightest)")}>
                  <td className={cn(cell, "text-center @max-sm:hidden text-body-sm text-(--color-text-secondary) tabular-nums")}>{n + 1}</td>
                  <th scope="row" className={cn(cell, "py-1 @max-3xl:w-full @max-3xl:max-w-0")}>
                    {/* The row opens too; this is what the keyboard and a screen reader use. */}
                    <button type="button" aria-expanded={i.id === openId} className="flex w-full items-center gap-2.5 rounded-small text-left outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
                      <Picture of={i.picture} className="size-7" />
                      <span title={i.name} className="min-w-0 @sm:@max-3xl:truncate">{i.name}</span>
                    </button>
                  </th>
                  <td className={cn(cell, "whitespace-nowrap @max-3xl:hidden")}>{a.place ?? unset}</td>
                  <td className={cn(cell, "@max-3xl:hidden")}>{supplierText(i) ?? unset}</td>
                  <td className={cn(cell, "whitespace-nowrap tabular-nums")}>{a.min === undefined ? unset : amount(a.min, a.unit)}</td>
                  <td className={cn(cell, "whitespace-nowrap @max-3xl:hidden")}>{orderedIn(i) ?? unset}</td>
                  <td className={cn(cell, "text-right whitespace-nowrap tabular-nums")}>
                    {priceInDoubt(i) ? (
                      <span className="rounded-circle bg-(--color-neutral-light) px-2.5 py-0.5 text-body-sm text-(--color-text-secondary)">Check</span>
                    ) : s?.price === undefined ? (
                      unset
                    ) : (
                      <>
                        <span className="@sm:@max-3xl:hidden">{dollars(s.price)}</span>
                        <span className="@max-sm:hidden @3xl:hidden">{priceText(s, a.unit)}</span>
                      </>
                    )}
                  </td>
                  <td className={cn(cell, "px-0")}><ChevronRight aria-hidden className="mx-auto size-4 text-(--color-text-secondary)" /></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={HEADS.length + 2} className="h-10 rounded-b-[11px] bg-(--color-neutral-lightest) px-3 text-body-sm font-medium">
                {shown.length} item{shown.length === 1 ? "" : "s"}{checks > 0 && `, ${checks} price${checks === 1 ? "" : "s"} to check`}
              </td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <div className="rounded-large border border-(--color-border-default) px-4 py-10 text-center text-body-md text-(--color-text-secondary)">
          <p>{searching ? `Nothing in stock matches “${query.trim()}”.` : book.items.length ? "Nothing here matches your filters." : "Nothing in stock yet. Add the first item you count."}</p>
          {Object.keys(filters).length > 0 && <Button variant="outline" size="sm" className="mt-3" onClick={() => setFilters({})}>Clear filters</Button>}
        </div>
      )}
      {children(shown)}
    </div>
  );
}

function FilterMenu({ book, outlet, filters, onChange }: { book: StockBook; outlet: string; filters: Filters; onChange: (f: Filters) => void }) {
  const values = (of: (i: StockEntry) => string) => [...new Set(book.items.map(of))].sort((a, b) => Number(a === NOT_SET) - Number(b === NOT_SET) || a.localeCompare(b, "en", { numeric: true }));
  const on = Object.keys(filters).length;
  const pick = (key: "supplier" | "place", v: string) => {
    const next = { ...filters, [key]: v };
    if (!v) delete next[key];
    onChange(next);
  };
  const choices = [
    { key: "supplier" as const, label: "Supplier", all: "Any supplier", options: values((i) => supplierText(i) ?? NOT_SET) },
    { key: "place" as const, label: "Kept in", all: "Anywhere", options: values((i) => atOutlet(i, outlet).place ?? NOT_SET) },
  ];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <ListFilter aria-hidden />
          Filters
          {on > 0 && <span className="rounded-circle bg-(--color-neutral-light) px-1.5 text-body-sm tabular-nums"><span className="sr-only">, on: </span>{on}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>Show only</DropdownMenuLabel>
        {choices.map((c) => (
          <DropdownMenuSub key={c.key}>
            <DropdownMenuSubTrigger>
              <span className="min-w-0 flex-1">{c.label}</span>
              {filters[c.key] && <span className="max-w-32 truncate text-(--color-text-secondary)">{filters[c.key]}</span>}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
              <DropdownMenuRadioGroup value={filters[c.key] ?? ""} onValueChange={(v) => pick(c.key, v)}>
                <DropdownMenuRadioItem value="">{c.all}</DropdownMenuRadioItem>
                {c.options.map((o) => <DropdownMenuRadioItem key={o} value={o}>{o}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ))}
        <DropdownMenuCheckboxItem
          checked={!!filters.check}
          onCheckedChange={(v) => {
            const next = { ...filters, check: true };
            if (!v) delete (next as Filters).check;
            onChange(next);
          }}
        >
          Something to check
        </DropdownMenuCheckboxItem>
        {on > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange({})}>Clear filters</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ───────────────────────── The panel beside it ─────────────────────────

function Panel({ book, shown, open, here, editor, outlet, outlets, go, change, setDirty, onRemove }: { book: StockBook; shown: StockEntry[]; open: Open; here: boolean; editor: boolean; outlet: string; outlets: string[]; go: (o: Open) => void; change: (c: StockChange, toast: string, then: Open) => Promise<void>; setDirty: (d: boolean) => void; onRemove: (i: StockEntry) => void }) {
  const [form, setForm] = useState<StockFormState>({ ready: false, busy: false });
  const item = open && "id" in open ? book.items.find((i) => i.id === open.id) : undefined;
  const adding = !!open && "adding" in open;
  const editing = editor && (adding || (!!open && "id" in open && open.editing));
  const at = item ? shown.findIndex((i) => i.id === item.id) : -1;
  const step = (by: number) => (!editing && at >= 0 && shown[at + by] ? () => go({ id: shown[at + by].id, editing: false }) : undefined);
  return (
    <DetailDrawer
      plain
      // Hidden, not closed, while another section shows, so unsaved edits are still there on the way back.
      open={here && (adding || !!item)}
      onClose={() => go(null)}
      title={item?.name ?? "New stock item"}
      bar={adding ? "Add item" : editing ? "Editing" : at >= 0 ? `${at + 1} of ${shown.length}` : undefined}
      onPrev={step(-1)}
      onNext={step(1)}
      actions={
        editor && item && !editing ? (
          <>
            <button type="button" aria-label={`Edit ${item.name}`} title="Edit" onClick={() => go({ id: item.id, editing: true })} className={roundBtn}><Pencil /></button>
            <button type="button" aria-label={`Delete ${item.name}`} title="Delete" onClick={() => onRemove(item)} className={roundBtn}><Trash2 /></button>
          </>
        ) : undefined
      }
      footer={
        editing ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="lg" disabled={form.busy} onClick={() => go(item ? { id: item.id, editing: false } : null)}>Cancel</Button>
            <Button size="lg" type="submit" form={FORM} disabled={!form.ready} loading={form.busy}>Save</Button>
          </div>
        ) : undefined
      }
    >
      {editing ? (
        <StockForm id={FORM} book={book} item={item} outlet={outlet} several={outlets.length > 1} onState={setForm} onDirty={setDirty} save={(next) => change({ save: next }, item ? "Saved" : `${next.name} added to stock`, { id: next.id, editing: false })} />
      ) : item ? (
        <StockView key={item.id} item={item} outlet={outlet} onSettle={editor ? (next, toast) => change({ save: next }, toast, open) : undefined} onEdit={() => go({ id: item.id, editing: true })} />
      ) : null}
    </DetailDrawer>
  );
}

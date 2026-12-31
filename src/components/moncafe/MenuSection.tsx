"use client";
// My restaurant → Menu (Figma "Menu, UX changes"): what the restaurant sells as a table, and beside it what one serving
// of an item uses. The records and their rules are in lib/moncafe/menuBook.
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown, Download, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { Skeleton } from "@/components/shadcn/skeleton";
import { CountTabs } from "@/components/ui/CountTabs";
import { DetailDrawer, roundBtn } from "@/components/ui/DetailDrawer";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { groupsOf, ingredientCount, round, search, summary, type Dish, type MenuBook, type MenuChange } from "@/lib/moncafe/menuBook";
import { allows } from "@/lib/moncafe/people";
import { saveBlob, xlsx, type Cell } from "@/lib/xlsx";
import { cn } from "@/lib/utils";
import { DishForm, type FormState } from "./DishForm";
import { DishView, Picture, usesTitle } from "./DishView";
import { SetupNotice } from "./parts";

const ALL = "all";
const FORM = "menu-item-form";
type Open = { id: string; editing: boolean } | { adding: true } | null;

/** The section's table and its "Add item" button, for SectionPage. */
export function useMenuSection(say: (toast: string) => void): { action: React.ReactNode; content: React.ReactNode } {
  const { data: book, error, setData } = useMc(() => mc.menu(), "", "menu");
  const me = useMe();
  const editor = !!me && allows(me, "editor");
  const here = useSearchParams().get("section") === "menu";
  const [open, setOpen] = useState<Open>(null);
  // Unsaved edits: leaving them asks first. `leaving` is where to go once they say so.
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ to: Open } | null>(null);
  const [removing, setRemoving] = useState<Dish | null>(null);
  const go = useCallback((to: Open) => (dirty ? setLeaving({ to }) : setOpen(to)), [dirty]);

  const change = async (c: MenuChange, toast: string, then: Open) => {
    setData(await mc.changeMenu(c));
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
        <Table book={book} open={open} onOpen={go}>
          {(shown) => <Panel key={open && "id" in open ? `${open.id}${open.editing}` : "new"} {...{ book, shown, open, here, editor, go, change, setDirty }} onRemove={setRemoving} />}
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
              setOpen(leaving.to);
            }}
          />
        )}
        {removing && <Ask title={`Delete ${removing.name}?`} text="It comes off the menu, with what it uses. Parts it shares with other items stay." keep="Cancel" act="Delete" onClose={() => setRemoving(null)} onAct={() => change({ remove: removing.id }, `${removing.name} deleted`, null)} />}
      </>
    ),
  };
}

export function Ask({ title, text, keep, act, onClose, onAct }: { title: string; text: string; keep: string; act: string; onClose: () => void; onAct: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <AlertDialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost" disabled={busy}>{keep}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              setBusy(true);
              onAct().then(onClose, (err: Error) => (setError(err.message), setBusy(false)));
            }}
          >
            {act}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ───────────────────────── The list ─────────────────────────

function download(book: MenuBook) {
  const rows = book.dishes.flatMap((d): Cell[][] => {
    const lines = [...groupsOf(d, book).flatMap((g) => g.lines.map((l) => ({ ...l, part: g.part.name }))), ...d.own.map((l) => ({ ...l, part: null }))];
    return lines.length ? lines.map((l) => [d.section, d.name, l.part, l.item, round(l.amount), l.unit]) : [[d.section, d.name, null, null, null, null]];
  });
  saveBlob(xlsx("Menu", ["Section", "Item", "Part", "Stock item", "Amount", "Unit"], rows, [18, 40, 26, 28, 10, 8], { filter: true }), "Menu.xlsx");
}

function Table({ book, open, onOpen, children }: { book: MenuBook; open: Open; onOpen: (o: Open) => void; children: (shown: Dish[]) => React.ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dir, setDir] = useState<"asc" | "desc" | null>(null);
  const searching = !!query.trim();
  // A search looks through the whole menu, so it shows under All; clearing it goes back to the tab they were on.
  const tab = searching ? ALL : picked && (picked === ALL || book.sections.includes(picked)) ? picked : (book.sections[0] ?? ALL);
  const inTab = searching ? search(book, query) : book.dishes.filter((d) => tab === ALL || d.section === tab);
  const shown = dir ? [...inTab].sort((a, b) => a.name.localeCompare(b.name) * (dir === "asc" ? 1 : -1)) : inTab;
  const openId = open && "id" in open ? open.id : null;
  const count = (s: string) => {
    const all = book.dishes.filter((d) => s === ALL || d.section === s);
    const checks = s === ALL ? 0 : all.filter((d) => d.check).length;
    return { count: all.length, ...(checks && { alert: `${checks} to check` }) };
  };
  const SortIcon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
  const cell = "border-r border-b px-3 text-left font-normal";
  return (
    <div className="@container">
      <CountTabs
        label="Menu sections"
        value={tab}
        onChange={(t) => (setPicked(t), setQuery(""))}
        tabs={[...book.sections.map((s) => ({ key: s, label: s, ...count(s) })), { key: ALL, label: "All", ...count(ALL) }]}
      />
      <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-0 flex-1 basis-56 @2xl:max-w-80">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--color-text-secondary)" />
          <Input type="search" aria-label="Search all dishes or ingredients" placeholder="Search all dishes or ingredients" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <Button variant="outline" className="@max-2xl:hidden" onClick={() => download(book)}>
          <Download aria-hidden />
          Download Excel
        </Button>
      </div>
      {shown.length ? (
        <table className="kf-table text-body-md text-(--color-text-primary)">
          <thead className="text-body-sm text-(--color-text-secondary)">
            <tr>
              <th className={cn(cell, "w-11 @max-sm:hidden")}><span className="sr-only">Number</span></th>
              <th scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className={cn(cell, "p-0 @max-sm:rounded-tl-[11px] @2xl:w-[42%]")}>
                <button type="button" onClick={() => setDir(dir === "asc" ? "desc" : dir === "desc" ? null : "asc")} className="flex h-9 w-full items-center justify-between gap-2 px-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)">
                  Item
                  <SortIcon aria-hidden className="size-3.5" />
                </button>
              </th>
              <th scope="col" className={cn(cell, "@max-2xl:hidden")}>{usesTitle(tab)}</th>
              <th scope="col" className={cn(cell, "w-28 @2xl:hidden")}>Ingredients</th>
              <th className={cn(cell, "w-10")}><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((d, i) => {
              const n = ingredientCount(d, book);
              const check = d.check && <span className="shrink-0 rounded-circle bg-(--color-warning-light) px-2 py-0.5 text-body-sm text-(--color-text-warning)">Check</span>;
              return (
                <tr key={d.id} onClick={() => onOpen({ id: d.id, editing: false })} className={cn("cursor-pointer transition-colors", d.id === openId ? "bg-(--brand-300)" : "hover:bg-(--color-neutral-lightest)")}>
                  <td className={cn(cell, "text-center @max-sm:hidden text-body-sm text-(--color-text-secondary) tabular-nums")}>{i + 1}</td>
                  <th scope="row" className={cn(cell, "py-1")}>
                    {/* The row opens too; this is what the keyboard and a screen reader use. */}
                    <button type="button" aria-expanded={d.id === openId} className="flex w-full items-center gap-2.5 rounded-small text-left outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
                      <Picture of={d.picture} className="size-8" />
                      <span className="min-w-0">{d.name}</span>
                    </button>
                  </th>
                  <td className={cn(cell, "py-1.5 @max-2xl:hidden")}>
                    <span className="flex items-center justify-between gap-3">
                      <span className={cn("min-w-0", !n && "text-(--color-text-secondary)")}>{n ? summary(d, book) : "Not added yet"}</span>
                      {check}
                    </span>
                  </td>
                  <td className={cn(cell, "tabular-nums @2xl:hidden")}>{check || n || "None yet"}</td>
                  <td className={cn(cell, "px-0")}><ChevronRight aria-hidden className="mx-auto size-4 text-(--color-text-secondary)" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="rounded-large border border-(--color-border-default) px-4 py-10 text-center text-body-md text-(--color-text-secondary)">
          {searching ? `Nothing on the menu matches “${query.trim()}”.` : "Nothing on the menu yet. Add the first item you sell."}
        </p>
      )}
      {children(shown)}
    </div>
  );
}

// ───────────────────────── The panel beside it ─────────────────────────

function Panel({ book, shown, open, here, editor, go, change, setDirty, onRemove }: { book: MenuBook; shown: Dish[]; open: Open; here: boolean; editor: boolean; go: (o: Open) => void; change: (c: MenuChange, toast: string, then: Open) => Promise<void>; setDirty: (d: boolean) => void; onRemove: (d: Dish) => void }) {
  const [form, setForm] = useState<FormState>({ ready: false, busy: false, also: { names: [], scales: false } });
  const { names, scales } = form.also;
  const dish = open && "id" in open ? book.dishes.find((d) => d.id === open.id) : undefined;
  const adding = !!open && "adding" in open;
  const editing = editor && (adding || (!!open && "id" in open && open.editing));
  const at = dish ? shown.findIndex((d) => d.id === dish.id) : -1;
  const step = (by: number) => (!editing && at >= 0 && shown[at + by] ? () => go({ id: shown[at + by].id, editing: false }) : undefined);
  return (
    <DetailDrawer
      plain
      // Hidden, not closed, while another section shows, so unsaved edits are still there on the way back.
      open={here && (adding || !!dish)}
      onClose={() => go(null)}
      title={dish?.name ?? "New menu item"}
      bar={adding ? "Add item" : editing ? "Editing" : at >= 0 ? `${at + 1} of ${shown.length}` : undefined}
      onPrev={step(-1)}
      onNext={step(1)}
      actions={
        editor && dish && !editing ? (
          <>
            <button type="button" aria-label={`Edit ${dish.name}`} title="Edit" onClick={() => go({ id: dish.id, editing: true })} className={roundBtn}><Pencil /></button>
            <button type="button" aria-label={`Delete ${dish.name}`} title="Delete" onClick={() => onRemove(dish)} className={roundBtn}><Trash2 /></button>
          </>
        ) : undefined
      }
      footer={
        editing ? (
          <>
          {names.length > 0 && (
            <div role="status" className="mb-4 max-h-40 overflow-y-auto rounded-large border border-(--color-warning-light) bg-(--color-warning-lightest) p-4 text-(--color-text-primary)">
              <p className="text-body-md font-medium">This also changes {names.length} other item{names.length === 1 ? "" : "s"}</p>
              <p className="mt-1 text-body-sm">{names.join(", ")}.</p>
              {scales && <p className="mt-1 text-body-sm">Bigger and smaller sizes change in proportion.</p>}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="lg" disabled={form.busy} onClick={() => go(dish ? { id: dish.id, editing: false } : null)}>Cancel</Button>
            <Button size="lg" type="submit" form={FORM} disabled={!form.ready} loading={form.busy}>{names.length ? `Save to ${names.length + 1} items` : "Save"}</Button>
          </div>
          </>
        ) : undefined
      }
    >
      {editing ? (
        <DishForm id={FORM} book={book} dish={dish} onState={setForm} onDirty={setDirty} save={(c, name) => change(c, dish ? "Saved" : `${name} added to the menu`, { id: c.save.id, editing: false })} />
      ) : dish ? (
        <DishView book={book} dish={dish} onSettle={editor ? (next, toast) => change({ save: next }, toast, open) : undefined} />
      ) : null}
    </DetailDrawer>
  );
}

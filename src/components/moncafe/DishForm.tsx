"use client";
// Adding or changing one menu item, in the side panel. Changing a part changes every item that shares it, so the form
// says which before it saves. Amounts are this item's own: a tray shows six servings and is divided back when saved.
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { PickOne, TextInput } from "@/components/mvp3/controls";
import { alsoChanges, groupsOf, NAME_MAX, sameName, UNITS, type Dish, type Line, type MenuBook, type Part, type Unit } from "@/lib/moncafe/menuBook";
import { shrink } from "@/lib/moncafe/pictures";
import { cn } from "@/lib/utils";
import { Picture, plural, usesTitle } from "./DishView";

/** A line as typed. `was`: the saved line it started from, so an amount nobody touched isn't rounded by saving. */
type Row = { key: string; item: string; amount: string; unit: Unit; was?: { line: Line; amount: string } };
type Group = { part: Part; times: number; rows: Row[]; open: boolean };
type Draft = { name: string; section: string; picture?: string; groups: Group[]; own: Row[] };

const typed = (n: number) => String(n >= 1 ? +n.toFixed(1) : +n.toPrecision(2));
const toRow = (line: Line, amount: number): Row => ({ key: crypto.randomUUID(), item: line.item, amount: typed(amount), unit: line.unit, was: { line, amount: typed(amount) } });
const blank = (): Row => ({ key: crypto.randomUUID(), item: "", amount: "", unit: "g" });
const toGroup = (part: Part, times: number, open: boolean): Group => ({ part, times, open, rows: part.lines.map((l) => toRow(l, l.amount * times)) });
const number = (s: string) => (s.trim() ? Number(s.replace(/,/g, "")) : NaN);
const good = (r: Row) => !!r.item.trim() && number(r.amount) > 0;
const touched = (r: Row) => !r.was || r.item !== r.was.line.item || r.amount !== r.was.amount || r.unit !== r.was.line.unit;
const edited = (g: Group) => g.rows.length !== g.part.lines.length || g.rows.some(touched);

const fresh = (book: MenuBook, dish?: Dish): Draft => ({
  name: dish?.name ?? "",
  section: dish?.section ?? book.sections[0] ?? "Menu",
  picture: dish?.picture,
  groups: dish ? groupsOf(dish, book).map((g) => toGroup(g.part, g.times, false)) : [],
  own: dish?.own.map((l) => toRow(l, l.amount)) ?? [],
});

/** `also`: the other items this save changes, and whether some take more or less of the part. */
export type FormState = { ready: boolean; busy: boolean; also: { names: string[]; scales: boolean } };

type Props = {
  id: string;
  book: MenuBook;
  dish?: Dish;
  save: (c: { save: Dish; parts?: Part[] }, name: string) => Promise<void>;
  /** For the buttons in the panel's footer. */
  onState: (s: FormState) => void;
  onDirty: (dirty: boolean) => void;
};

export function DishForm({ id, book, dish, save, onState, onDirty }: Props) {
  const [draft, setDraft] = useState(() => fresh(book, dish));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [dishId] = useState(() => dish?.id ?? `d-${crypto.randomUUID()}`);
  const file = useRef<HTMLInputElement>(null);
  const items = useId();
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const setGroup = (part: string, patch: Partial<Group>) => set({ groups: draft.groups.map((g) => (g.part.id === part ? { ...g, ...patch } : g)) });

  const parts = draft.groups.filter(edited);
  const others = alsoChanges(parts.map((g) => g.part.id), dishId, book);
  const scales = new Set([...parts.map((g) => g.times), ...others.flatMap((d) => d.uses.filter((u) => parts.some((g) => g.part.id === u.part)).map((u) => u.times))]).size > 1;
  const rows = [...draft.groups.flatMap((g) => g.rows), ...draft.own];
  const ready = !busy && dirty && !!draft.name.trim() && !!draft.section && rows.every(good) && (!!dish || rows.length > 0);
  const names = others.map((d) => d.name).join("\n");
  useEffect(() => onState({ ready, busy, also: { names: names ? names.split("\n") : [], scales } }), [ready, busy, names, scales, onState]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  // A name that only differs in capitals is the same stock item.
  const line = (r: Row, times = 1): Line => {
    if (r.was && !touched(r)) return r.was.line;
    const name = r.item.trim();
    const amount = r.was && r.amount === r.was.amount ? r.was.line.amount : number(r.amount) / times;
    return { item: book.items.find((i) => sameName(i.name, name))?.name ?? name, amount, unit: r.unit };
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const next: Dish = {
        id: dishId,
        name: draft.name.trim(),
        section: draft.section,
        ...(draft.picture && { picture: draft.picture }),
        uses: draft.groups.map((g) => ({ part: g.part.id, times: g.times })),
        own: draft.own.map((r) => line(r)),
        ...(dish?.check && { check: dish.check }),
      };
      await save({ save: next, ...(parts.length && { parts: parts.map((g) => ({ ...g.part, lines: g.rows.map((r) => line(r, g.times)) })) }) }, next.name);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const addPicture = async (f?: File) => {
    if (!f) return;
    setError("");
    try {
      set({ picture: await shrink(f) });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form id={id} onSubmit={submit} aria-label={dish ? `Edit ${dish.name}` : "New menu item"} className="space-y-4">
      <div className="flex items-center gap-4">
        {(dish || draft.picture) && <Picture of={draft.picture} className="size-[72px] rounded-large" />}
        <div className="min-w-0">
          <h2 className="mb-2 text-subtitle-md font-medium text-(--color-text-primary)">{dish?.name ?? "New menu item"}</h2>
          <Button variant="outline" size="sm" onClick={() => file.current?.click()}>{draft.picture ? "Change picture" : "Add picture"}</Button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (void addPicture(e.target.files?.[0]), (e.target.value = ""))} />
        </div>
      </div>
      <TextInput label="Name" autoComplete="off" maxLength={NAME_MAX} placeholder="For example, Pad Thai with Shrimp" value={draft.name} onChange={(name) => set({ name })} />
      <PickOne label="Section" value={draft.section} onChange={(section) => set({ section })} options={(book.sections.length ? book.sections : ["Menu"]).map((s) => ({ value: s, label: s }))} />
      <div>
        <h3 className="text-body-md font-medium text-(--color-text-primary)">{usesTitle(draft.section)}</h3>
        {!dish && <p className="mt-1 text-body-md text-(--color-text-secondary)">Add a part you already make, like shredded chicken, and its ingredients come with it. Or add ingredients one at a time.</p>}
      </div>
      <datalist id={items}>{book.items.map((i) => <option key={i.name} value={i.name} />)}</datalist>
      {draft.groups.map((g) => {
        const Icon = g.open ? ChevronDown : ChevronRight;
        return (
          <div key={g.part.id} role="group" aria-label={g.part.name}>
            <button type="button" aria-expanded={g.open} onClick={() => setDraft((d) => ({ ...d, groups: d.groups.map((x) => (x.part.id === g.part.id ? { ...x, open: !x.open } : x)) }))} className="flex min-h-10 w-full items-center gap-2.5 rounded-medium border border-(--color-border-default) bg-(--color-neutral-lightest) px-3 text-left text-body-md outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 font-medium">{g.part.name}</span>
              <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{plural(g.rows.length)}</span>
            </button>
            {g.open && (
              <div className="mt-3">
                <Rows rows={g.rows} set={(next) => setGroup(g.part.id, { rows: next })} list={items} book={book} least={1} />
                <div className="mt-2 flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setGroup(g.part.id, { rows: [...g.rows, blank()] })}><Plus aria-hidden />Add to this part</Button>
                  <Button variant="ghost" size="sm" onClick={() => set({ groups: draft.groups.filter((x) => x.part.id !== g.part.id) })}>Take this part off</Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {draft.own.length > 0 && draft.groups.length > 0 && <h4 className="text-body-md font-medium text-(--color-text-primary)">Other ingredients</h4>}
      {draft.own.length > 0 && <Rows rows={draft.own} set={(own) => set({ own })} list={items} book={book} />}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-expanded={picking} onClick={() => setPicking(!picking)}><Plus aria-hidden />Add a part</Button>
        <Button variant="outline" size="sm" onClick={() => set({ own: [...draft.own, blank()] })}><Plus aria-hidden />Add ingredient</Button>
      </div>
      {picking && (
        <PartPicker
          parts={book.parts.filter((p) => !draft.groups.some((g) => g.part.id === p.id))}
          onPick={(p) => {
            set({ groups: [...draft.groups, toGroup(p, 1, false)] });
            setPicking(false);
          }}
        />
      )}
      {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
    </form>
  );
}

/** Stock item, amount and unit, one row each. */
function Rows({ rows, set, list, book, least = 0 }: { rows: Row[]; set: (rows: Row[]) => void; list: string; book: MenuBook; least?: number }) {
  const put = (key: string, patch: Partial<Row>) => set(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const grid = "grid grid-cols-[minmax(0,1fr)_72px_84px_32px] items-start gap-2";
  return (
    <div className="space-y-2">
      <div aria-hidden className={cn(grid, "text-body-sm text-(--color-text-secondary)")}>
        <span>Stock item</span>
        <span>Amount</span>
        <span>Unit</span>
      </div>
      {rows.map((r) => {
        const name = r.item.trim();
        const unknown = !!name && !book.items.some((i) => sameName(i.name, name));
        const n = number(r.amount);
        return (
          <div key={r.key} className={grid}>
            <div className="min-w-0">
              <Input aria-label="Stock item" list={list} autoComplete="off" maxLength={NAME_MAX} placeholder="Type or pick" value={r.item} onChange={(e) => put(r.key, { item: e.target.value })} />
              {unknown && <p className="mt-1 text-body-sm text-(--color-text-secondary)">New stock item</p>}
            </div>
            <Input aria-label={`Amount of ${name || "this item"}`} inputMode="decimal" autoComplete="off" aria-invalid={(!!r.amount.trim() && !(n > 0)) || undefined} value={r.amount} onChange={(e) => put(r.key, { amount: e.target.value })} className="tabular-nums" />
            <PickOne label={`Unit for ${name || "this item"}`} hideLabel width={84} value={r.unit} onChange={(unit) => put(r.key, { unit })} options={UNITS.map((u) => ({ value: u, label: u }))} />
            <Button variant="ghost" size="icon" aria-label={`Remove ${name || "this row"}`} disabled={rows.length <= least} onClick={() => set(rows.filter((x) => x.key !== r.key))}><Trash2 aria-hidden className="text-(--color-text-secondary)" /></Button>
          </div>
        );
      })}
    </div>
  );
}

function PartPicker({ parts, onPick }: { parts: Part[]; onPick: (p: Part) => void }) {
  const [query, setQuery] = useState("");
  const found = parts.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div role="group" aria-label="Parts you make" className="rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-2 shadow-[0_4px_16px_rgb(0_0_0/0.08)]">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--color-text-secondary)" />
        <Input type="search" aria-label="Search parts" placeholder="Search parts" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), found.length === 1 && onPick(found[0]))} className="pl-9" />
      </div>
      <ul className="mt-1 max-h-60 overflow-y-auto">
        {found.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onPick(p)} className="flex min-h-9 w-full items-center justify-between gap-3 rounded-medium px-3 text-left text-body-md text-(--color-text-primary) outline-none hover:bg-(--color-neutral-lightest) focus-visible:bg-(--color-neutral-light)">
              {p.name}
              <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{plural(p.lines.length)}</span>
            </button>
          </li>
        ))}
        {!found.length && <li className="px-3 py-2 text-body-md text-(--color-text-secondary)">{parts.length ? "No part with that name." : "No parts to add."}</li>}
      </ul>
    </div>
  );
}

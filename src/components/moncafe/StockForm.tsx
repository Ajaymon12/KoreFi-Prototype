"use client";
// Adding or changing one stock item, in the side panel. The name and suppliers are the same at every outlet; the numbers
// are only this outlet's.
import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { CheckField, Field, PickOne, TextInput } from "@/components/mvp3/controls";
import { NAME_MAX } from "@/lib/moncafe/menuBook";
import { shrink } from "@/lib/moncafe/pictures";
import { atOutlet, COUNT_TEXT, COUNTS, manyUnits, MOST_SELLERS, UNIT_WORDS, type AtOutlet, type Count, type Seller, type StockBook, type StockEntry } from "@/lib/moncafe/stockBook";
import { Picture } from "./DishView";
import { UsualChip } from "./StockView";

type SellerRow = { key: string; name: string; size: string; perCase: string; price: string; was?: Seller };
type Draft = { name: string; section: string; picture?: string; made: boolean; min: string; most: string; recount: string; unit: string; holds: string; place: string; count: Count; sellers: SellerRow[] };

const typed = (n?: number) => (n === undefined ? "" : String(n));
const number = (s: string) => (s.trim() ? Number(s.replace(/[$,]/g, "")) : NaN);
/** Empty is fine: it's saved as not set. */
const okay = (s: string, least = 0) => !s.trim() || number(s) >= least;
const value = (s: string) => (s.trim() ? number(s) : undefined);
const toRow = (s: Seller): SellerRow => ({ key: crypto.randomUUID(), name: s.name, size: s.size ?? "", perCase: String(s.perCase), price: s.price === undefined ? "" : s.price.toFixed(2), was: s });
const blank = (): SellerRow => ({ key: crypto.randomUUID(), name: "", size: "", perCase: "1", price: "" });

function fresh(book: StockBook, outlet: string, item?: StockEntry): Draft {
  const a: AtOutlet = item ? atOutlet(item, outlet) : { unit: "bag", count: "day" };
  return { name: item?.name ?? "", section: item?.section ?? book.sections[0] ?? "Stock", picture: item?.picture, made: !!item?.made, min: typed(a.min), most: typed(a.most), recount: typed(a.recount), unit: a.unit, holds: a.holds ?? "", place: a.place ?? "", count: a.count, sellers: item?.sellers.map(toRow) ?? [] };
}

export type StockFormState = { ready: boolean; busy: boolean };
type Props = { id: string; book: StockBook; item?: StockEntry; outlet: string; /** There are other outlets. */ several: boolean; save: (next: StockEntry) => Promise<void>; /** For the buttons in the panel's footer. */ onState: (s: StockFormState) => void; onDirty: (dirty: boolean) => void };

export function StockForm({ id, book, item, outlet, several, save, onState, onDirty }: Props) {
  const [draft, setDraft] = useState(() => fresh(book, outlet, item));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [itemId] = useState(() => item?.id ?? `s-${crypto.randomUUID()}`);
  const file = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const setSeller = (key: string, patch: Partial<SellerRow>) => set({ sellers: draft.sellers.map((s) => (s.key === key ? { ...s, ...patch } : s)) });

  const known = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const places = known(book.items.flatMap((i) => Object.values(i.at).map((a) => a.place)));
  const names = known(book.items.flatMap((i) => i.sellers.map((s) => s.name)));
  const units = known([...UNIT_WORDS, ...book.items.flatMap((i) => Object.values(i.at).map((a) => a.unit)), draft.unit]);
  const many = manyUnits(draft.unit);

  const sellersOk = draft.made || draft.sellers.every((s) => (!!s.name.trim() || s.was?.name === "") && number(s.perCase) >= 1 && Number.isInteger(number(s.perCase)) && okay(s.price));
  const ready = !busy && dirty && !!draft.name.trim() && [draft.min, draft.most, draft.recount].every((s) => okay(s)) && sellersOk;
  useEffect(() => onState({ ready, busy }), [ready, busy, onState]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const seller = (r: SellerRow): Seller => {
    const [perCase, price, size] = [number(r.perCase), value(r.price), r.size.trim()];
    // A price or pack they've just corrected isn't asked about again; anything else they didn't touch still is.
    const same = r.was && perCase === r.was.perCase && price === r.was.price && size === (r.was.size ?? "");
    return { name: r.name.trim(), perCase, ...(size && { size }), ...(price !== undefined && { price }), ...(r.was?.pack && { pack: true }), ...(same && r.was?.checks && { checks: r.was.checks }) };
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    const had = item?.at[outlet];
    const min = value(draft.min);
    const at: AtOutlet = {
      unit: draft.unit,
      count: draft.count,
      ...(draft.holds.trim() && { holds: draft.holds.trim() }),
      ...(min !== undefined && { min }),
      ...(value(draft.most) !== undefined && { most: value(draft.most) }),
      ...(value(draft.recount) !== undefined && { recount: value(draft.recount) }),
      ...(draft.place.trim() && { place: draft.place.trim() }),
      // What the counts showed, only while it's still about the same unit and minimum.
      ...(had?.unit === draft.unit && { ...(had.used !== undefined && { used: had.used }), ...(had.low && had.min === min && { low: had.low }) }),
    };
    try {
      await save({ id: itemId, name: draft.name.trim(), section: draft.section, ...(draft.picture && { picture: draft.picture }), ...(draft.made && { made: true }), at: { ...item?.at, [outlet]: at }, sellers: draft.made ? [] : draft.sellers.map(seller) });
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

  const heading = "text-body-md font-medium text-(--color-text-primary)";
  return (
    <form id={id} onSubmit={submit} aria-label={item ? `Edit ${item.name}` : "New stock item"} className="space-y-6">
      <div className="flex items-center gap-4">
        {(item || draft.picture) && <Picture of={draft.picture} className="size-[72px] rounded-large" />}
        <div className="min-w-0">
          <h2 className="mb-2 text-subtitle-md font-medium text-(--color-text-primary)">{item?.name ?? "New stock item"}</h2>
          <Button variant="outline" size="sm" onClick={() => file.current?.click()}>{draft.picture ? "Change picture" : "Add picture"}</Button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (void addPicture(e.target.files?.[0]), (e.target.value = ""))} />
        </div>
      </div>
      <section className="space-y-3">
        {several && <h3 className={heading}>Every outlet</h3>}
        <TextInput label="Name" autoComplete="off" maxLength={NAME_MAX} placeholder="For example, Jasmine rice" value={draft.name} onChange={(name) => set({ name })} />
        <PickOne label="Section" value={draft.section} onChange={(section) => set({ section })} options={(book.sections.length ? book.sections : ["Stock"]).map((s) => ({ value: s, label: s }))} />
      </section>
      <section className="space-y-3">
        <div>
          <h3 className={heading}>At {outlet}</h3>
          {several && <p className="mt-0.5 text-body-sm text-(--color-text-secondary)">Other outlets keep their own numbers.</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Amount label="Minimum" unit={many} value={draft.min} onChange={(min) => set({ min })} />
          <Amount label="Most that fits" unit={many} value={draft.most} onChange={(most) => set({ most })} />
          <PickOne label="Counted in" value={draft.unit} onChange={(unit) => set({ unit })} options={units.map((u) => ({ value: u, label: u.charAt(0).toUpperCase() + u.slice(1) }))} />
          <TextInput label="Each one holds" autoComplete="off" maxLength={40} placeholder="For example, 10 lb" value={draft.holds} onChange={(holds) => set({ holds })} />
        </div>
        <PickOrNew label="Where it’s kept" none="Not set" add="New place" placeholder="For example, Walk-in" options={places} value={draft.place} onChange={(place) => set({ place })} />
        <div className="grid grid-cols-2 gap-3">
          <PickOne label="Count this item" value={draft.count} onChange={(count) => set({ count })} options={COUNTS.map((c) => ({ value: c, label: COUNT_TEXT[c] }))} />
          <Amount label="Ask to recount above" unit={many} value={draft.recount} onChange={(recount) => set({ recount })} />
        </div>
      </section>
      <section className="space-y-3">
        <h3 className={heading}>Suppliers</h3>
        <CheckField label="Made in your kitchen, never ordered" checked={draft.made} onChange={(made) => set({ made })} />
        {!draft.made && draft.sellers.map((s, i) => {
          const cased = number(s.perCase) > 1;
          const each = cased ? (s.was?.pack ? "pack" : "case") : draft.unit;
          return (
            <div key={s.key} role="group" aria-label={s.name || "New supplier"} className="space-y-3 rounded-large border border-(--color-border-default) p-4">
              {s.was?.name ? (
                <p className="flex items-center gap-2 text-body-md font-medium text-(--color-text-primary)">{s.name}{i === 0 && <UsualChip />}</p>
              ) : (
                <PickOrNew label="Supplier" none="Choose a supplier" add="New supplier" placeholder="Supplier’s name" options={names} value={s.name} onChange={(name) => setSeller(s.key, { name })} />
              )}
              <div className="grid grid-cols-3 items-end gap-2">
                <TextInput label="Comes in" autoComplete="off" maxLength={40} placeholder={`10 lb ${draft.unit}`} value={s.size} onChange={(size) => setSeller(s.key, { size })} />
                <TextInput label={`In a ${s.was?.pack ? "pack" : "case"}`} inputMode="numeric" autoComplete="off" aria-invalid={!(number(s.perCase) >= 1) || undefined} value={s.perCase} onChange={(perCase) => setSeller(s.key, { perCase })} />
                <TextInput label={`Price a ${each}`} inputMode="decimal" autoComplete="off" placeholder="$0.00" aria-invalid={!okay(s.price) || undefined} value={s.price} onChange={(price) => setSeller(s.key, { price })} />
              </div>
              <div className="flex flex-wrap gap-1">
                {i > 0 && s.name && <Button variant="ghost" size="sm" onClick={() => set({ sellers: [s, ...draft.sellers.filter((x) => x.key !== s.key)] })}>Make usual</Button>}
                <Button variant="ghost" size="sm" onClick={() => set({ sellers: draft.sellers.filter((x) => x.key !== s.key) })}>Remove</Button>
              </div>
            </div>
          );
        })}
        {!draft.made && draft.sellers.length < MOST_SELLERS && <Button variant="outline" size="sm" onClick={() => set({ sellers: [...draft.sellers, blank()] })}><Plus aria-hidden />Add supplier</Button>}
      </section>
      {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
    </form>
  );
}

/** A number with its unit beside it: "2  bags". */
function Amount({ label, unit, value: v, onChange }: { label: string; unit: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <div className="relative">
        <Input id={id} inputMode="decimal" autoComplete="off" placeholder="Not set" aria-describedby={`${id}-unit`} aria-invalid={!okay(v) || undefined} value={v} onChange={(e) => onChange(e.target.value)} className="pr-18 tabular-nums" />
        <span id={`${id}-unit`} className="pointer-events-none absolute top-1/2 right-3 max-w-16 -translate-y-1/2 truncate text-body-sm text-(--color-text-secondary)">{unit}</span>
      </div>
    </Field>
  );
}

const NEW = "\0new";
const NONE = "\0none";
/** Pick one of the names already in use, or type a new one. */
function PickOrNew({ label, options, none, add, placeholder, value: v, onChange }: { label: string; options: string[]; none?: string; add: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  const [typing, setTyping] = useState(false);
  if (typing)
    return (
      <div className="flex items-end gap-2">
        <TextInput label={label} className="flex-1" autoFocus autoComplete="off" maxLength={40} placeholder={placeholder} value={v} onChange={onChange} />
        <Button variant="ghost" onClick={() => (setTyping(false), onChange(""))}>Pick from list</Button>
      </div>
    );
  const all = v && !options.includes(v) ? [...options, v] : options;
  return <PickOne label={label} value={v || (none ? NONE : undefined)} onChange={(x) => (x === NEW ? (setTyping(true), onChange("")) : onChange(x === NONE ? "" : x))} options={[...(none ? [{ value: NONE, label: none }] : []), ...all.map((o) => ({ value: o, label: o })), { value: NEW, label: `+ ${add}` }]} />;
}

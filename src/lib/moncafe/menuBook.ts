// The restaurant's menu as records (My restaurant → Menu): each item, and what one serving of it uses. A part (shredded
// chicken, a sauce) is written once and shared by every item that uses it, so its amounts can't drift apart. `times` is
// how much of the part an item takes: a tray 6, a side 0.5. Shared by the page and the server (server/menuBook).

export const UNITS = ["g", "ml", "oz", "piece"] as const;
export type Unit = (typeof UNITS)[number];
export type Line = { item: string; amount: number; unit: Unit };
/** What a part is on the plate: the order the list names them in, and sauces are counted ("2 sauces"). */
export const KINDS = ["base", "main", "veg", "topping", "sauce"] as const;
export type Kind = (typeof KINDS)[number];
/** `short`: its name in the list, when that differs ("pad thai noodles" for Base Pad Thai). */
export type Part = { id: string; name: string; short?: string; kind: Kind; lines: Line[] };
export type Use = { part: string; times: number };
/** Something in the recipe that looks wrong, for the owner to settle. `add`: the ingredient that may be missing. */
export type Check = { text: string; add?: Line };
/** `picture`: a file in public/menu, or a small picture the owner added. */
export type Dish = { id: string; name: string; section: string; picture?: string; uses: Use[]; own: Line[]; check?: Check };
export type StockItem = { name: string; picture?: string };
export type MenuBook = { sections: string[]; dishes: Dish[]; parts: Part[]; items: StockItem[] };

export const EMPTY_BOOK: MenuBook = { sections: [], dishes: [], parts: [], items: [] };
export const NAME_MAX = 80;
export const MOST_DISHES = 400;
export const MOST_LINES = 40;
export const PICTURE_MAX = 40_000;

const lower = (s: string) => s.trim().toLowerCase();
export const sameName = (a: string, b: string) => lower(a) === lower(b);

export type Group = { part: Part; times: number; lines: Line[] };
export const scaled = (lines: Line[], times: number): Line[] => lines.map((l) => ({ ...l, amount: l.amount * times }));
/** An item's parts, each with this item's own amounts. */
export const groupsOf = (d: Dish, book: MenuBook): Group[] =>
  d.uses.flatMap((u) => {
    const part = book.parts.find((p) => p.id === u.part);
    return part ? [{ part, times: u.times, lines: scaled(part.lines, u.times) }] : [];
  });

/** How many different stock items it uses: sugar in two sauces is one. */
export const ingredientCount = (d: Dish, book: MenuBook) => new Set([...groupsOf(d, book).flatMap((g) => g.lines), ...d.own].map((l) => lower(l.item))).size;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const BRANDS = /^(arizona|coke|knorr|sprite)\b/i;
/** "Fried chicken" → "fried chicken", but "MSG", "Pad Thai" and brands keep their capitals. */
const inline = (s: string) => (!BRANDS.test(s) && /^[A-Z][a-z]+(\s[^A-Z]*)?$/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const lineName = (l: Line) => (l.unit === "piece" ? `${amountText(l)} ${inline(l.item)}` : inline(l.item));

/** The list's one line: "Rice, fried chicken, vegetables, 2 sauces", or for something made of one part, its two biggest
 *  ingredients: "Rice, vegetable oil and 3 more". */
export function summary(d: Dish, book: MenuBook): string {
  const groups = groupsOf(d, book);
  if (groups.length + (d.own.length ? 1 : 0) <= 1) {
    const lines = [...(groups[0]?.lines ?? d.own)].sort((a, b) => b.amount - a.amount);
    const more = lines.length - 2;
    return capital(lines.slice(0, 2).map(lineName).join(", ")) + (more > 0 ? ` and ${more} more` : "");
  }
  const by = (k: Kind) => groups.filter((g) => g.part.kind === k).map((g) => inline(g.part.short ?? g.part.name));
  const own = [...d.own].sort((a, b) => b.amount - a.amount).map(lineName);
  const sauces = by("sauce");
  const plate = [...by("base"), ...own, ...by("main"), ...by("veg"), ...by("topping")];
  return capital([...plate, ...(sauces.length > 1 && plate.length ? [`${sauces.length} sauces`] : sauces)].join(", "));
}

/** 168.7 → "169", 0.147 → "0.15". Amounts are weighed in a kitchen, so nothing finer is shown. */
export const round = (n: number) => (n >= 1 ? Math.round(n) : +n.toPrecision(2));
export const amountText = (l: Pick<Line, "amount" | "unit">) => `${round(l.amount).toLocaleString("en-US")}${l.unit === "piece" ? "" : ` ${l.unit}`}`;

/** The other items a change to these parts also changes. */
export const alsoChanges = (parts: string[], d: string | null, book: MenuBook) => book.dishes.filter((x) => x.id !== d && x.uses.some((u) => parts.includes(u.part)));

export function search(book: MenuBook, text: string): Dish[] {
  const words = lower(text).split(/\s+/).filter(Boolean);
  return book.dishes.filter((d) => {
    const all = lower([d.name, d.section, ...groupsOf(d, book).flatMap((g) => [g.part.name, ...g.part.lines.map((l) => l.item)]), ...d.own.map((l) => l.item)].join(" "));
    return words.every((w) => all.includes(w));
  });
}

// ───────── Reading what's sent or saved ─────────

const text = (v: unknown, max = NAME_MAX) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,60}$/.test(v);
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 1_000_000 ? v : null);

const cleanLine = (l: Record<string, unknown>): Line | null => {
  const [item, n] = [text(l.item), amount(l.amount)];
  return item && n ? { item, amount: n, unit: UNITS.includes(l.unit as Unit) ? (l.unit as Unit) : "g" } : null;
};
const cleanLines = (v: unknown) => list(v).slice(0, MOST_LINES).flatMap((l) => cleanLine(l) ?? []);
export const cleanPicture = (v: unknown) => (typeof v === "string" && (/^[a-z0-9-]{1,60}$/.test(v) || (v.length <= PICTURE_MAX && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v))) ? v : undefined);

export function cleanPart(v: unknown): Part | null {
  const p = (v ?? {}) as Record<string, unknown>;
  const [name, lines] = [text(p.name), cleanLines(p.lines)];
  if (!isId(p.id) || !name || !lines.length) return null;
  return { id: p.id, name, ...(text(p.short) && { short: text(p.short) }), kind: KINDS.includes(p.kind as Kind) ? (p.kind as Kind) : "main", lines };
}
export function cleanDish(v: unknown): Dish | null {
  const d = (v ?? {}) as Record<string, unknown>;
  const [name, section, picture] = [text(d.name), text(d.section), cleanPicture(d.picture)];
  if (!isId(d.id) || !name || !section) return null;
  const c = d.check as Record<string, unknown> | undefined;
  const add = c?.add ? cleanLine(c.add as Record<string, unknown>) : null;
  return {
    id: d.id,
    name,
    section,
    ...(picture && { picture }),
    uses: list(d.uses).slice(0, 20).flatMap((u) => (isId(u.part) && amount(u.times) ? [{ part: u.part, times: u.times as number }] : [])),
    own: cleanLines(d.own),
    ...(c && text(c.text, 300) && { check: { text: text(c.text, 300), ...(add && { add }) } }),
  };
}
export function cleanBook(v: unknown): MenuBook {
  const b = (v ?? {}) as Record<string, unknown>;
  const parts = list(b.parts).flatMap((p) => cleanPart(p) ?? []);
  const dishes = list(b.dishes).slice(0, MOST_DISHES).flatMap((d) => cleanDish(d) ?? []).map((d) => ({ ...d, uses: d.uses.filter((u) => parts.some((p) => p.id === u.part)) }));
  const sections = [...new Set([...(Array.isArray(b.sections) ? b.sections.map((s) => text(s)).filter(Boolean) : []), ...dishes.map((d) => d.section)])];
  const items = list(b.items).flatMap((i) => (text(i.name) ? [{ name: text(i.name), ...(cleanPicture(i.picture) && { picture: cleanPicture(i.picture) }) }] : []));
  return { sections, dishes, parts, items };
}

/** One change at a time, so two people editing different items don't undo each other. */
export type MenuChange = { save: Dish; /** The shared parts edited with it. */ parts?: Part[] } | { remove: string };
export function changed(book: MenuBook, c: MenuChange): MenuBook {
  if ("remove" in c) return { ...book, dishes: book.dishes.filter((d) => d.id !== c.remove) };
  const parts = book.parts.map((p) => c.parts?.find((x) => x.id === p.id) ?? p);
  const i = book.dishes.findIndex((d) => d.id === c.save.id);
  const dishes = i < 0 ? [...book.dishes, c.save] : book.dishes.map((d, j) => (j === i ? c.save : d));
  // A new ingredient joins the stock items, so the next item can pick it.
  const used = [...c.save.own, ...(c.parts ?? []).flatMap((p) => p.lines)].map((l) => l.item);
  const fresh = [...new Set(used)].filter((name) => !book.items.some((i) => sameName(i.name, name)));
  return cleanBook({ ...book, parts, dishes, items: [...book.items, ...fresh.map((name) => ({ name }))] });
}

// The restaurant's stock as records (My restaurant → Stock): each item, the numbers each outlet keeps for it, and who
// sells it. The name and suppliers are the same everywhere; minimums, places and counting are an outlet's own.
// Shared by the page and the server (server/stockBook).
import { cleanPicture, sameName, type MenuBook } from "./menuBook";

export const COUNTS = ["day", "week", "never"] as const;
export type Count = (typeof COUNTS)[number];
export const COUNT_TEXT: Record<Count, string> = { day: "Every day", week: "Every Friday", never: "Don’t count" };

/** `unit` is singular ("bag"), `holds` what one is ("10 lb"). `recount`: a count above this is asked again. `used`: about
 *  how many go in a day. `low`: how many of the last counts were under the minimum. */
export type AtOutlet = { unit: string; holds?: string; min?: number; most?: number; place?: string; count: Count; recount?: number; used?: number; low?: { times: number; of: number } };
/** Something that looks wrong, for the owner to settle. `fix`: what pressing `yes` changes; without one, that opens the
 *  form. `no` keeps things as they are. `price`: the price itself is in doubt, so the list says Check instead of it. */
export type StockCheck = { title: string; text: string; price?: boolean; fix?: { price?: number; size?: string; perCase?: number }; yes: string; no: string };
/** `size`: how one comes ("10 lb bag"). `perCase` 1: sold one at a time, so `price` is for one; otherwise for the case. */
export type Seller = { name: string; size?: string; perCase: number; pack?: boolean; price?: number; checks?: StockCheck[] };
/** `sellers`: the usual one first. `made`: made in the kitchen, never ordered. */
export type StockEntry = { id: string; name: string; section: string; picture?: string; made?: boolean; at: Record<string, AtOutlet>; sellers: Seller[] };
export type StockBook = { sections: string[]; items: StockEntry[] };

export const EMPTY_STOCK: StockBook = { sections: [], items: [] };
export const MOST_ITEMS = 600;
export const MOST_SELLERS = 8;
export const UNIT_WORDS = ["bag", "bottle", "box", "bundle", "can", "case", "gallon", "pack", "piece", "unit"];

const lower = (s: string) => s.trim().toLowerCase();
const plural = (u: string) => (/(s|x|ch|sh)$/.test(u) ? `${u}es` : u.endsWith("y") ? `${u.slice(0, -1)}ies` : `${u}s`);
export const manyUnits = plural;
/** 0.5 of a bag → "Half a bag", 1 → "1 bag", 0.3 → "0.3 bags". */
export function amount(n: number, unit: string): string {
  if (n === 0.5) return `Half ${/^[aeio]/.test(unit) ? "an" : "a"} ${unit}`;
  return `${n.toLocaleString("en-US")} ${n === 1 ? unit : plural(unit)}`;
}
export const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** An outlet's numbers. One that has none yet still counts in the same unit as the others, with nothing else set. */
export function atOutlet(item: StockEntry, outlet: string): AtOutlet {
  const own = item.at[outlet];
  if (own) return own;
  const other = Object.values(item.at)[0];
  return { unit: other?.unit ?? "unit", ...(other?.holds && { holds: other.holds }), count: "never" };
}
export const usual = (item: StockEntry): Seller | undefined => item.sellers[0];
export const supplierText = (item: StockEntry) => (item.made ? "Made in-house" : usual(item)?.name || null);
export const orderedIn = (item: StockEntry) => {
  const s = usual(item);
  return item.made ? "Not ordered" : !s ? null : s.perCase > 1 ? `${s.pack ? "Pack" : "Case"} of ${s.perCase}` : "Single";
};
export const priceUnit = (s: Seller, unit: string) => (s.perCase > 1 ? (s.pack ? "pack" : "case") : unit);
/** "$44.99 a unit". */
export const priceText = (s: Seller, unit: string) => (s.price === undefined ? null : `${dollars(s.price)} ${/^[aeio]/.test(priceUnit(s, unit)) ? "an" : "a"} ${priceUnit(s, unit)}`);
/** "35 lb unit, ordered one at a time", "3 lb unit, case of 6". */
export const sellerNote = (s: Seller) => {
  const how = s.perCase > 1 ? `${s.pack ? "pack" : "case"} of ${s.perCase}` : "ordered one at a time";
  return s.size ? `${s.size}, ${how}` : how.charAt(0).toUpperCase() + how.slice(1);
};
export const priceInDoubt = (item: StockEntry) => !!usual(item)?.checks?.some((c) => c.price);
export const toCheck = (item: StockEntry) => item.sellers.some((s) => s.checks?.length);

/** The seller once a check is answered: with its fix, or as it was. Either way it isn't asked again. */
export function settled(s: Seller, check: StockCheck, fix: boolean): Seller {
  const { checks, ...rest } = { ...s, ...(fix && check.fix) };
  const left = (checks ?? []).filter((c) => c.title !== check.title);
  return left.length ? { ...rest, checks: left } : rest;
}

/** The menu says "Pot stickers" and "Sauce cup", the stock list "Pot sticker" and "Sauce cup (2 oz)". */
const loose = (s: string) => lower(s).replace(/\s*\([\d.]+ ?oz\)$/, "").replace(/s$/, "");
export const isSameItem = (a: string, b: string) => sameName(a, b) || loose(a) === loose(b);
/** The menu items whose recipe has this in it. */
export function usedIn(item: StockEntry, menu: MenuBook): string[] {
  const has = (lines: { item: string }[]) => lines.some((l) => isSameItem(l.item, item.name));
  const parts = new Set(menu.parts.filter((p) => has(p.lines)).map((p) => p.id));
  return menu.dishes.filter((d) => has(d.own) || d.uses.some((u) => parts.has(u.part))).map((d) => d.name);
}
/** The menu with a stock item's new name in every recipe, so renaming it here doesn't lose what uses it. */
export function renamedInMenu(menu: MenuBook, from: string, to: string): MenuBook {
  const fix = <T extends { item: string }>(lines: T[]) => lines.map((l) => (isSameItem(l.item, from) ? { ...l, item: to } : l));
  return {
    ...menu,
    parts: menu.parts.map((p) => ({ ...p, lines: fix(p.lines) })),
    dishes: menu.dishes.map((d) => ({ ...d, own: fix(d.own) })),
    items: menu.items.map((i) => (isSameItem(i.name, from) ? { ...i, name: to } : i)),
  };
}

export type Filters = { supplier?: string; place?: string; check?: boolean };
export const NOT_SET = "Not set";
export function find(book: StockBook, text: string, outlet: string): StockEntry[] {
  const words = lower(text).split(/\s+/).filter(Boolean);
  return book.items.filter((i) => {
    const all = lower([i.name, i.section, i.made ? "made in-house" : "", atOutlet(i, outlet).place ?? "", ...i.sellers.map((s) => s.name)].join(" "));
    return words.every((w) => all.includes(w));
  });
}
export const passes = (i: StockEntry, f: Filters, outlet: string) =>
  (!f.supplier || (supplierText(i) ?? NOT_SET) === f.supplier || i.sellers.some((s) => s.name === f.supplier)) && (!f.place || (atOutlet(i, outlet).place ?? NOT_SET) === f.place) && (!f.check || toCheck(i));

export const COLUMNS = ["name", "place", "supplier", "min", "ordered", "price"] as const;
export type Column = (typeof COLUMNS)[number];
/** By one column; what isn't set stays last whichever way it's sorted. */
export function sorted(items: StockEntry[], by: Column, dir: "asc" | "desc", outlet: string): StockEntry[] {
  const value = (i: StockEntry): string | number | null | undefined => {
    if (by === "name") return i.name;
    if (by === "place") return atOutlet(i, outlet).place;
    if (by === "supplier") return supplierText(i);
    if (by === "min") return atOutlet(i, outlet).min;
    if (by === "ordered") return i.made ? null : usual(i)?.perCase;
    return priceInDoubt(i) ? null : usual(i)?.price;
  };
  return items
    .map((i) => [i, value(i) ?? null] as const)
    .sort(([, a], [, b]) => (a === null || b === null ? Number(a === null) - Number(b === null) : (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { numeric: true })) * (dir === "asc" ? 1 : -1)))
    .map(([i]) => i);
}

// ───────── Reading what's sent or saved ─────────

type Loose = Record<string, unknown>;
const text = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const num = (v: unknown, least = 0) => (typeof v === "number" && Number.isFinite(v) && v >= least && v <= 1_000_000 ? v : undefined);
/** Leaves out what isn't set, so a saved record has no empty fields. */
const only = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;

const cleanCheck = (c: Loose): StockCheck | null => {
  const [title, body, yes, no] = [text(c.title), text(c.text, 300), text(c.yes, 40), text(c.no, 40)];
  if (!title || !body || !yes || !no) return null;
  const f = c.fix as Loose | undefined;
  const fix = f && typeof f === "object" ? only({ price: num(f.price), size: text(f.size) || undefined, perCase: num(f.perCase, 1) }) : undefined;
  return only({ title, text: body, price: c.price === true || undefined, fix: fix && Object.keys(fix).length ? fix : undefined, yes, no });
};
const cleanSeller = (s: Loose): Seller => {
  const checks = list(s.checks).slice(0, 5).flatMap((c) => cleanCheck(c) ?? []);
  return { name: text(s.name), ...only({ size: text(s.size) || undefined, perCase: Math.round(num(s.perCase, 1) ?? 1), pack: s.pack === true || undefined, price: num(s.price), checks: checks.length ? checks : undefined }) };
};
const cleanAt = (v: unknown): AtOutlet => {
  const a = (v ?? {}) as Loose;
  const low = a.low as Loose | undefined;
  const [times, of] = [num(low?.times), num(low?.of, 1)];
  return only({
    unit: lower(text(a.unit, 30)) || "unit",
    holds: text(a.holds, 40) || undefined,
    min: num(a.min),
    most: num(a.most),
    place: text(a.place, 40) || undefined,
    count: COUNTS.includes(a.count as Count) ? (a.count as Count) : "never",
    recount: num(a.recount),
    used: num(a.used),
    low: times !== undefined && of !== undefined ? { times, of } : undefined,
  });
};
export function cleanEntry(v: unknown): StockEntry | null {
  const i = (v ?? {}) as Loose;
  const [id, name, section] = [text(i.id, 60), text(i.name), text(i.section, 40)];
  if (!/^[\w-]+$/.test(id) || !name || !section) return null;
  const at = i.at && typeof i.at === "object" ? Object.entries(i.at as Loose).slice(0, 100) : [];
  const made = i.made === true;
  return {
    ...only({ id, name, section, picture: cleanPicture(i.picture), made: made || undefined }),
    at: Object.fromEntries(at.flatMap(([outlet, a]) => (text(outlet) ? [[text(outlet), cleanAt(a)]] : []))),
    sellers: made ? [] : list(i.sellers).slice(0, MOST_SELLERS).map(cleanSeller),
  };
}
export function cleanStock(v: unknown): StockBook {
  const b = (v ?? {}) as Loose;
  const items = list(b.items).slice(0, MOST_ITEMS).flatMap((i) => cleanEntry(i) ?? []);
  const sections = [...new Set([...(Array.isArray(b.sections) ? b.sections.map((s) => text(s, 40)).filter(Boolean) : []), ...items.map((i) => i.section)])];
  return { sections, items };
}

/** One item at a time, so two people changing different items don't undo each other. */
export type StockChange = { save: StockEntry } | { remove: string };
export function changedStock(book: StockBook, c: StockChange): StockBook {
  if ("remove" in c) return { ...book, items: book.items.filter((i) => i.id !== c.remove) };
  const had = book.items.some((i) => i.id === c.save.id);
  return cleanStock({ ...book, items: had ? book.items.map((i) => (i.id === c.save.id ? c.save : i)) : [...book.items, c.save] });
}

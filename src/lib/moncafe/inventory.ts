// What the Inventory agent knows, read from My restaurant notes (Knowledge base): the stock items staff count, each
// supplier's lead time and order days, what each menu item uses, and big orders coming up. Plain text in, so an owner
// edits them like any other note. Shared by the server (server/inventory) and the dashboard.

import type { Knowledge } from "./knowledge";

/** One counted item. `per`: how much of the base unit one count unit holds (fl oz for volume, grams for weight, 1 for each). */
export type StockItem = { key: string; name: string; unit: string; kind: "vol" | "wt" | "each"; per: number; pack: number; keep: number; shelf: number | null; supplier: string; price: number | null; /** Where it's kept. */ place?: string; /** Fewer than this is low. */ low?: number; /** More than this is checked when it's counted. */ high?: number; /** Count units used in a day, roughly. */ use?: number; /** Grams in each pack it comes in, biggest first, when that changes between deliveries. The count is still kept in count units; what's said and shown is grams. */ sizes?: number[] };
/** `lead`: days from ordering to delivery. `cutoff`: order by, minutes from midnight. `orderDays`: null = every day. */
export type SupplierRule = { name: string; lead: number; cutoff: number | null; orderDays: number[] | null; note: string };
/** One menu item and the stock it uses, in each item's count unit. */
export type Usage = { menu: string; uses: { item: string; amount: number }[] };
/** A big order (catering, an office breakfast) on a weekday, at one outlet or all. Unconfirmed ones are the what-if. */
export type BigOrder = { day: number; outlet: string | null; what: { menu: string; qty: number }[]; confirmed: boolean; about: string; text: string };

export const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_RE = (d: string) => new RegExp(`\\b${d.slice(0, 3)}(?:${d.slice(3)})?s?\\b`, "i");
export const daysIn = (text: string) => WEEKDAYS.flatMap((d, n) => (DAY_RE(d).test(text) ? [n] : []));
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const lines = (note: string) =>
  note
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
const split = (l: string) => {
  const i = l.indexOf(":");
  return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : null;
};

// ───────── Units ─────────

/** fl oz in a volume unit, grams in a weight unit. */
const VOL: Record<string, number> = { oz: 1, ounce: 1, floz: 1, ml: 1 / 29.5735, milliliter: 1 / 29.5735, millilitre: 1 / 29.5735, l: 33.814, liter: 33.814, litre: 33.814, cup: 8, pint: 16, pt: 16, quart: 32, qt: 32, gallon: 128, gal: 128 };
const WT: Record<string, number> = { g: 1, gram: 1, gramme: 1, kg: 1000, kilo: 1000, kilogram: 1000, lb: 453.6, pound: 453.6 };
const unitWord = (w: string) => w.toLowerCase().replace(/\.$/, "").replace(/(?<=[a-z]{3}|^lb|^kg|^gm)s$/, "").replace(/^gm$/, "g").replace(/^fl\s*oz$/, "floz").replace(/^bunche?$/, "bundle");

/** "gallon" · "carton (32 oz)" · "bag (5 lb)" · "each": what one count unit holds. */
function sizeOf(unit: string): Pick<StockItem, "kind" | "per"> {
  const inside = /\(\s*(\d+(?:\.\d+)?)\s*([a-z ]+?)\s*\)/i.exec(unit);
  // "(560 oz / 35 lb)": the second says the ounces are a weight.
  const weight = /\(.*\/\s*(\d+(?:\.\d+)?)\s*(lb|kg|g)\s*\)/i.exec(unit);
  if (weight) return { kind: "wt", per: Number(weight[1]) * WT[weight[2].toLowerCase()] };
  if (inside) {
    const u = unitWord(inside[2]);
    if (u in WT && u !== "oz") return { kind: "wt", per: Number(inside[1]) * WT[u] };
    if (u in VOL) return { kind: "vol", per: Number(inside[1]) * VOL[u] };
  }
  const u = unitWord(unit.replace(/\(.*\)/, "").trim());
  if (u in VOL) return { kind: "vol", per: VOL[u] };
  if (u in WT) return { kind: "wt", per: WT[u] };
  return { kind: "each", per: 1 };
}

/** Grams in a fluid ounce of cooking oil, so a jug can be counted in pounds or in gallons. */
const OIL = 29.5735 * 0.92;
const isOil = (i: StockItem) => /\boil\b/i.test(i.name);
const isWeight = (u: string) => u in WT || u === "oz" || u === "ounce";
const grams = (u: string) => (u in WT ? WT[u] : 28.35);
/** What things come in when the list only says "unit": a bag of tofu is one, and so is a jar of garlic. */
const HOLDERS = new Set(["bag", "pack", "packet", "tin", "bottle", "jar", "jug", "tub", "block", "sack"]);

/** One measure as another: pounds as kilos, cups as liters. With `oil`, a volume as a weight too. Null: they don't measure the same thing. */
export function convert(amount: number, from: string, to: string, oil = false): number | null {
  const [a, b] = [unitWord(from), unitWord(to)];
  // "oz" is a weight beside a weight, and fluid ounces beside a volume.
  if (isWeight(a) && isWeight(b)) return (amount * grams(a)) / grams(b);
  if (a in VOL && b in VOL) return (amount * VOL[a]) / VOL[b];
  if (oil && a in VOL && isWeight(b)) return (amount * VOL[a] * OIL) / grams(b);
  if (oil && isWeight(a) && b in VOL) return (amount * grams(a)) / OIL / VOL[b];
  return null;
}
export const isMeasure = (unit: string) => unitWord(unit) in VOL || unitWord(unit) in WT;
/** So many count units, or cases, of an item in another unit: 2 bags of pork in kilos. */
export function fromCountUnits(item: StockItem, units: number, to: string): number | null {
  const u = unitWord(to);
  if (/^(?:case|box)$/.test(u)) return item.pack > 1 ? units / item.pack : null;
  if (item.kind === "each") return null;
  return convert(units * item.per, item.kind === "wt" ? "g" : "floz", u, isOil(item));
}

/** An amount said in `unit` as count units of `item` ("9 oz" of whole milk → 0.07 gallons). Null: a unit that doesn't fit. */
export function toCountUnits(item: StockItem, amount: number, unit: string): number | null {
  const u = unitWord(unit.trim());
  if (!u || u === "each" || u === "unit" || u === "piece" || u === "pc" || keyOf(u) === keyOf(unitWord(item.unit.replace(/\(.*\)/, "").trim()))) return amount;
  if (item.kind === "vol" && u in VOL) return (amount * VOL[u]) / item.per;
  // "oz" on a weight item is ounces of weight.
  if (item.kind === "wt" && (u in WT || u === "oz" || u === "ounce")) return (amount * (!(u in WT) ? 28.35 : WT[u])) / item.per;
  if (item.kind === "wt" && u in VOL && isOil(item)) return (amount * VOL[u] * OIL) / item.per;
  const own = unitWord(item.unit.replace(/\(.*\)/, "").trim());
  if (HOLDERS.has(u) && (own === "unit" || (u === "pack" && item.kind === "wt"))) return amount;
  return null;
}

/** "gallons", "cartons", "bags": the count unit, plural, without its size. */
export function unitName(item: StockItem, n = 2): string {
  const u = item.unit.replace(/\(.*\)/, "").trim() || "each";
  if (u === "each") return "";
  return n === 1 ? u : u.endsWith("s") ? u : `${u}s`;
}
/** "6 gallons", "20 butter croissants" (each items read as their name). In grams when it comes in more than one pack size: "3,500 grams". */
export const amountText = (item: StockItem, n: number) => (item.sizes ? `${gramsText(n * item.per)} grams` : inUnits(item, n));
/** The same in count units, whatever the item. */
export const inUnits = (item: StockItem, n: number) => `${fmtNum(n)}${unitName(item, n) ? ` ${unitName(item, n)}` : ""}`;
/** Only the number, where the item says the rest. */
export const shortAmount = (item: StockItem, n: number) => (item.sizes ? amountText(item, n) : fmtNum(n));
/** 3500 → "3,500". */
export const gramsText = (g: number) => Math.round(g).toLocaleString("en-US");
/** How many of each pack size, by grams: { 1000: 2, 300: 5 }. */
export type Packs = Record<string, number>;
export const gramsIn = (p: Packs) => Object.entries(p).reduce((g, [size, n]) => g + Number(size) * n, 0);
/** The packs an amount could be made of, when nobody said: whole ones if that fits, the biggest first. */
export function packsFor(sizes: number[], g: number): Packs {
  const [big, small] = sizes;
  for (let n = Math.floor(g / big + 1e-9); n >= 0; n--) {
    const m = (g - n * big) / small;
    if (Math.abs(m - Math.round(m)) < 1e-6) return { [big]: n, [small]: Math.round(m) };
  }
  return { [big]: Math.round((g / big) * 100) / 100, [small]: 0 };
}
/** One decimal, or two when that's exactly the number: 0.25 of a bag stays 0.25. */
export const fmtNum = (n: number) => (Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? String(Math.round(n * 100) / 100) : n.toFixed(1).replace(/\.0$/, ""));
/** "10 lb": what one count unit holds, when the note says. */
export const sizeText = (item: StockItem) => /\(\s*(.+?)\s*(?:\/.*)?\)/.exec(item.unit)?.[1] ?? "";

// ───────── The notes ─────────

/** Stock items: "Whole milk: gallon, case of 4, keep 10, shelf 32, Milk and dairy, $18 a case". */
export function stockItemsOf(k: Pick<Knowledge, "stockItems">): StockItem[] {
  return lines(k.stockItems ?? "").flatMap((l) => {
    const p = split(l);
    if (!p) return [];
    const [name, rest] = p;
    const item: StockItem = { key: keyOf(name), name, unit: "each", kind: "each", per: 1, pack: 1, keep: 0, shelf: null, supplier: "", price: null };
    const parts = rest.split(",").map((x) => x.trim()).filter(Boolean);
    parts.forEach((part, i) => {
      let m: RegExpExecArray | null;
      if ((m = /^(?:case|pack|box|crate) of (\d+)/i.exec(part))) item.pack = Number(m[1]);
      else if ((m = /^(?:keep|buffer|par|min(?:imum)?)\s*(?:at least\s*)?(\d+(?:\.\d+)?)/i.exec(part))) item.keep = Number(m[1]);
      else if ((m = /^low (?:under|below)\s*(\d+(?:\.\d+)?)/i.exec(part))) item.low = Number(m[1]);
      else if ((m = /^uses?\s*(\d+(?:\.\d+)?) a day/i.exec(part))) item.use = Number(m[1]);
      else if ((m = /^check (?:over|above)\s*(\d+(?:\.\d+)?)/i.exec(part))) item.high = Number(m[1]);
      else if ((m = /^shelf(?: max| space)?\s*(\d+)/i.exec(part))) item.shelf = Number(m[1]);
      else if ((m = /\$\s*(\d+(?:\.\d+)?)/.exec(part))) item.price = Number(m[1]);
      else if (/^single$/i.test(part)) item.pack = 1;
      else if ((m = /^also (?:comes )?in (\d+) g$/i.exec(part)) && item.kind === "wt") item.sizes = [...(item.sizes ?? [item.per]), Number(m[1])].sort((a, b) => b - a);
      else if (i > 0 && (m = /^(?:in|on) (?:the )?(.+)/i.exec(part))) item.place = m[1];
      else if (i === 0) Object.assign(item, { unit: part }, sizeOf(part));
      else if (!item.supplier) item.supplier = part;
    });
    return [item];
  });
}

const timeIn = (text: string): number | null => {
  if (/\bby noon\b/i.test(text)) return 12 * 60;
  const m = /\bby\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return h * 60 + Number(m[2] ?? 0);
};

/**
 * Suppliers, one a line: "Milk and dairy: order by 2 PM for next-morning delivery", "Coffee beans: order Monday and
 * Thursday by noon, delivered in 2 days", "Coffee beans: order Monday, delivered Wednesday". A supplier with no line
 * delivers the next day, any day.
 */
export function suppliersOf(k: Pick<Knowledge, "suppliers">): SupplierRule[] {
  return lines(k.suppliers ?? "").flatMap((l) => {
    const p = split(l);
    if (!p) return [];
    const [name, note] = p;
    const orderPart = /\border(?:s|ed)?\b([^,.;]*)/i.exec(note)?.[1] ?? "";
    const orderDays = daysIn(orderPart.replace(/\bby\b.*$/i, ""));
    const deliverPart = /\bdeliver(?:ed|s|y)?\b([^,.;]*)/i.exec(note)?.[1] ?? "";
    const deliverDays = daysIn(deliverPart);
    let lead = 1;
    const n = /\bin (\d+) days?\b|\b(\d+)[- ]day\b/i.exec(note);
    if (n) lead = Number(n[1] ?? n[2]);
    else if (orderDays.length && deliverDays.length) lead = (deliverDays[0] - orderDays[0] + 7) % 7 || 7;
    return [{ name, lead, cutoff: timeIn(note), orderDays: orderDays.length ? orderDays : null, note }];
  });
}

export const supplierOf = (rules: SupplierRule[], name: string): SupplierRule => rules.find((r) => keyOf(r.name) === keyOf(name)) ?? { name, lead: 1, cutoff: null, orderDays: null, note: "" };

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/** The named thing a phrase means, by shared words ("croissants" → the first croissant item; "almond" → almond croissants). */
export function matchName<T>(phrase: string, things: T[], nameOf: (t: T) => string, aliases: Record<string, string> = {}): T | undefined {
  // An alias adds a word ("coffee" also means espresso), never takes one away.
  const said = new Set(wordsOf(phrase).flatMap((w) => (aliases[w] ? [w, aliases[w]] : [w])));
  let best: T | undefined;
  let score = 0;
  for (const t of things) {
    const words = wordsOf(nameOf(t));
    const s = words.filter((w) => said.has(w)).length;
    // Ties go to the item whose whole name was said ("butter croissants" over "almond croissants" for "croissants" is a tie: first wins).
    if (s > score || (s === score && s > 0 && words.every((w) => said.has(w)) && !wordsOf(nameOf(best!)).every((w) => said.has(w)))) [best, score] = [t, s];
  }
  return best;
}

/** What each menu item uses: "Latte: whole milk 9 oz, espresso beans 18 g". Amounts become each item's count units. */
export function usageOf(k: Pick<Knowledge, "usage">, items: StockItem[]): { usage: Usage[]; problems: string[] } {
  const problems: string[] = [];
  const usage = lines(k.usage ?? "").flatMap((l) => {
    const p = split(l);
    if (!p) return [];
    const [menu, rest] = p;
    const uses = rest.split(",").flatMap((part) => {
      const m = /^(.*?)\s*(\d+(?:\.\d+)?)\s*([a-z. ]*)$/i.exec(part.trim());
      const item = m && matchName(m[1], items, (i) => i.name);
      if (!m || !item) {
        problems.push(`${menu}: “${part.trim()}” isn't a stock item`);
        return [];
      }
      const amount = toCountUnits(item, Number(m[2]), m[3]);
      if (amount == null) {
        problems.push(`${menu}: ${m[3].trim()} doesn't fit ${item.name} (counted in ${unitName(item) || "each"})`);
        return [];
      }
      return [{ item: item.key, amount }];
    });
    return uses.length ? [{ menu, uses }] : [];
  });
  return { usage, problems };
}

/**
 * Big orders: "Fri, Hyde Park: 40 lattes, 30 butter croissants. Office breakfast for Northwind, not confirmed".
 * The day and outlet before the colon (no outlet: every outlet); menu items with how many after it.
 */
export function bigOrdersOf(k: Pick<Knowledge, "bigOrders">, menu: string[], outlets: string[]): BigOrder[] {
  return lines(k.bigOrders ?? "").flatMap((l) => {
    const p = split(l);
    if (!p) return [];
    const [head, rest] = p;
    const day = daysIn(head)[0];
    if (day == null) return [];
    const outlet = outlets.find((o) => keyOf(head).includes(keyOf(o))) ?? null;
    const what: BigOrder["what"] = [];
    const about: string[] = [];
    for (const part of rest.split(/[,;.]/).map((x) => x.trim()).filter(Boolean)) {
      const m = /^(\d+)\s+(.+)$/.exec(part);
      const name = m && matchName(m[2], menu, (x) => x);
      if (m && name) what.push({ menu: name, qty: Number(m[1]) });
      else if (!/^(?:not |un)confirmed$|^confirmed$|^tentative$|^maybe$/i.test(part)) about.push(part);
    }
    const confirmed = !/\b(?:not confirmed|unconfirmed|tentative|maybe|pending)\b/i.test(rest);
    return what.length ? [{ day, outlet, what, confirmed, about: about.join(", ") || "Big order", text: l }] : [];
  });
}

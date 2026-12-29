// Each outlet's stock, updated when staff share a count. Kept as one mc_connections row an outlet (piece "stock-now"), so
// no new table is needed. On a developer's computer without a database it's kept in memory until the app restarts.
// Apart from the Inventory agent's own counts (server/inventory): sharing one doesn't order anything, and approving an
// order here only saves it: the route emails the supplier (server/vendors). Server only.
import { randomUUID } from "node:crypto";
import { arrivesOn, dayAt, daysBetween, addDays, DEFAULT_DELIVERY } from "../delivery";
import { unitName } from "../inventory";
import { casesText, orderLines } from "../managerPractice";
import { priceOf, type OrderMessage } from "../orderMessage";
import { tzOr } from "../time";
import { orderOf, type OutletStock, type StockOrder } from "../stock";
import { db, dbConfigured } from "./db";
import type { StockCount } from "./inventory";
import { getKnowledge } from "./knowledge";
import { currentOrg } from "./org";
import { STOCK_PIECE } from "./people";
import { termsAt, usualTerms } from "./vendors";

/** `v` changes on every save, so two people sharing at once can't undo each other. */
type Row = { id: string; name: string; meta: { v: string; stock: OutletStock } };
const g = globalThis as unknown as { __kfStock?: Map<string, OutletStock> };
const memory = (g.__kfStock ??= new Map());
const rows = (more: Record<string, string> = {}) => db.select<Row>("mc_connections", { piece: `eq.${STOCK_PIECE}`, order: "created_at.asc", ...more });

/** The stock after this count: its numbers replace the old ones, and what it left out keeps the number it had. */
export function withCount(old: OutletStock | null, c: StockCount, by: string, at: string): OutletStock {
  const again = old?.id === c.id;
  return {
    outlet: c.outlet,
    id: c.id,
    by,
    at,
    counted: c.items.filter((i) => i.key in c.counts || i.key in (c.na ?? {})).length,
    notes: c.notes ?? [],
    ...(old?.order && { order: old.order }),
    ...(old?.coming && { coming: old.coming }),
    items: c.items.map((i) => {
      const had = old?.items.find((x) => x.key === i.key);
      const counted = i.key in c.counts;
      // Sharing the same count again only corrects it: the number before is still the one from the count before.
      const was = !counted || (again && had?.at === old!.at) ? (had?.was ?? null) : (had?.count ?? null);
      return { key: i.key, name: i.name, unit: unitName(i, 1), units: unitName(i), place: i.place ?? "", low: i.low ?? null, count: counted ? c.counts[i.key] : (had?.count ?? null), at: counted ? at : (had?.at ?? ""), was, na: i.key in (c.na ?? {}), ...(i.sizes && { grams: i.per }) };
    }),
  };
}

export const shareCount = (c: StockCount, by: string, now: Date) => change(c.outlet, (old) => withCount(old, c, by, now.toISOString()));

/** For the manager to read. */
export class OrderError extends Error {}

/** The stock with this order approved. An order that's approved already stays as it is. */
export function withOrder(o: OutletStock | null, want: { id: string; at: string; cases: Record<string, unknown>; message?: OrderMessage | null; prices?: Record<string, number>; /** Who it's ordered from, when the manager picked. */ supplier?: string; /** The day it arrives, by supplier. */ arrives?: (supplier: string) => string }, by: string, at: string): OutletStock {
  if (!o || o.id !== want.id || o.at !== want.at) throw new OrderError("There’s a newer count. Check it, then approve again.");
  if (orderOf(o)) return o;
  const lines: StockOrder["lines"] = orderLines(o).flatMap((l) => {
    const n = want.cases[l.line.key] ?? 0;
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 99) throw new OrderError("Pick whole numbers from 0 to 99.");
    return n ? [{ key: l.line.key, name: l.line.name, supplier: want.supplier ?? l.supplier, cases: n as number, price: priceOf({ name: l.line.name, price: want.prices?.[l.line.name] }) ?? undefined, amount: casesText(l, n as number), count: l.line.count!, low: l.line.low }] : [];
  });
  if (!lines.length) throw new OrderError("Nothing to order yet. Add an item first.");
  const on = want.arrives ?? (() => arrivesOn(DEFAULT_DELIVERY, at.slice(0, 10)));
  const each = new Map(orderLines(o).map((l) => [l.line.key, l.each]));
  // What came weeks ago has been counted since.
  const recent = (o.coming ?? []).filter((c) => c.on >= addDays(at.slice(0, 10), -7));
  const coming = [...recent, ...lines.map((l) => ({ id: o.id, key: l.key, units: l.cases * (each.get(l.key) ?? 1), on: on(l.supplier) }))];
  return { ...o, coming, order: { id: o.id, at, by, arrives: lines.map((l) => on(l.supplier)).sort().at(-1), lines, ...(want.message && { message: want.message }) } };
}
export async function approveOrder(outlet: string, want: Parameters<typeof withOrder>[1], by: string, now: Date): Promise<OutletStock> {
  const [picked, usual, tz] = await Promise.all([want.supplier ? termsAt(want.supplier) : null, want.supplier ? null : usualTerms(), timezone()]);
  if (want.supplier && !picked) throw new OrderError(`${want.supplier} isn’t on the vendor list any more. Pick another vendor.`);
  const arrives = (supplier: string) => arrivesOn(picked?.delivery ?? usual?.deliveries[supplier] ?? DEFAULT_DELIVERY, dayAt(now, tz));
  return change(outlet, (old) => withOrder(old, { ...want, prices: picked?.prices ?? usual!.prices, arrives }, by, now.toISOString()));
}
/** The restaurant's time zone, read again every 5 minutes: the stock is asked for every few seconds. */
const zones = new Map<string, { tz: string; until: number }>();
async function timezone(): Promise<string> {
  if (!dbConfigured()) return tzOr(null);
  const { id } = currentOrg();
  const kept = zones.get(id);
  if (kept && kept.until > Date.now()) return kept.tz;
  const k = await getKnowledge().catch(() => null);
  const tz = tzOr(k?.timezone);
  if (k) zones.set(id, { tz, until: Date.now() + 5 * 60_000 });
  return tz;
}
/** An older count needs counting again, not a bigger order for the days since. */
const MOST_SINCE = 3;
/** With what an order needs: what things cost (what an approved order was approved at, or else today's price), when an order would
 *  arrive, and what's on its way. Something due on the day of the count is still on its way: it may not have been there to count. */
export function withTerms(o: OutletStock, t: Awaited<ReturnType<typeof usualTerms>>, tz: string, now: Date): OutletStock {
  const today = dayAt(now, tz);
  const counted = o.at ? dayAt(new Date(o.at), tz) : today;
  const since = Math.min(MOST_SINCE, Math.max(0, daysBetween(counted, today)));
  const arrives = Object.fromEntries(Object.entries(t.deliveries).map(([name, d]) => {
    const on = arrivesOn(d, today);
    return [name, { on, days: since + daysBetween(today, on) }];
  }));
  return {
    ...o,
    arrives,
    items: o.items.map((i) => ({
      ...i,
      price: orderOf(o)?.lines.find((l) => l.key === i.key)?.price ?? t.prices[i.name],
      // This count's own order isn't: it's what the count needs.
      coming: (o.coming ?? []).filter((c) => c.key === i.key && c.id !== o.id && c.on >= counted).reduce((n, c) => n + c.units, 0) || undefined,
    })),
  };
}
export async function priced(stocks: OutletStock[]): Promise<OutletStock[]> {
  const [terms, tz] = await Promise.all([usualTerms(), timezone()]);
  const now = new Date();
  return stocks.map((o) => withTerms(o, terms, tz, now));
}

/** Keeps how emailing this approval went. */
export const orderEmailed = (outlet: string, approvedAt: string, email: NonNullable<StockOrder["email"]>) =>
  change(outlet, (old) => {
    if (!old) throw new Error("There's no stock to update.");
    return old.order?.at === approvedAt ? { ...old, order: { ...old.order, email } } : old;
  });

async function change(outlet: string, next: (old: OutletStock | null) => OutletStock): Promise<OutletStock> {
  if (!dbConfigured()) {
    const stock = next(memory.get(outlet) ?? null);
    memory.set(outlet, stock);
    return stock;
  }
  for (let i = 0; i < 4; i++) {
    const [row] = await rows({ name: `eq.${outlet}`, limit: "1" });
    const stock = next(row?.meta.stock ?? null);
    const meta = { v: randomUUID(), stock };
    if (!row) {
      await db.insert("mc_connections", { piece: STOCK_PIECE, name: outlet, secret: "", meta });
      return stock;
    }
    if ((await db.updateWhere("mc_connections", { id: `eq.${row.id}`, "meta->>v": `eq.${row.meta.v}` }, { meta })).length) return stock;
  }
  throw new Error("Someone else is changing this stock right now.");
}

/** Forgets these outlets' counts and approvals, for starting practice again. Which ones had any. */
export async function clearStock(outlets: string[]): Promise<string[]> {
  if (!dbConfigured()) return outlets.filter((o) => memory.delete(o));
  const gone = (await rows()).filter((r) => outlets.includes(r.meta.stock.outlet));
  await Promise.all(gone.map((r) => db.remove("mc_connections", r.id)));
  return gone.map((r) => r.meta.stock.outlet);
}

/** Every outlet's stock, the newest count first. `outlets`: only these; empty: all. */
export async function stockNow(outlets: string[]): Promise<OutletStock[]> {
  const all = dbConfigured() ? (await rows()).map((r) => r.meta.stock) : [...memory.values()];
  return all.filter((s) => !outlets.length || outlets.includes(s.outlet)).sort((a, b) => b.at.localeCompare(a.at));
}

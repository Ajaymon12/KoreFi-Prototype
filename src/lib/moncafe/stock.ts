// The stock a manager sees: each outlet's latest number for every item, from the counts staff shared.
// Shared by the server (server/stock) and the phone app (mobile/ManagerApp).

import { gramsText } from "./inventory";

/** `count` null: never counted. `at`: when that number was shared, which can be before the last count if it was left out of it. `was`: the number before. */
export type StockLine = { key: string; name: string; unit: string; units: string; place: string; low: number | null; count: number | null; at: string; was: number | null; /** Not here today, in the last count. */ na: boolean; /** For one case, from My restaurant. Added when it's read. */ price?: number; /** On its way from earlier approved orders. Added when it's read. */ coming?: number; /** What one count unit weighs, for what comes in more than one pack size: it's shown in grams. */ grams?: number };
/** "3 bags", or "3,500 g". */
export const stockAmount = (i: Pick<StockLine, "unit" | "units" | "grams">, n: number) => (i.grams ? `${gramsText(n * i.grams)} g` : `${n}${i.unit ? ` ${n === 1 ? i.unit : i.units}` : ""}`);
/** `id`: the count it came from, so sharing a correction isn't a new count. `counted`: how many of the items that count had. */
/** What a manager approved from a count: `amount` in words ("2 cases"), and the count and minimum it was approved on. */
export type StockOrder = { /** The count's id. */ id: string; /** To the supplier, as the manager left it. */ message?: { subject: string; text: string }; /** How emailing it went. Left out: it wasn't tried. */ email?: { to: string; ok: boolean }; at: string; by: string; /** The day it should arrive, 2026-12-30. */ arrives?: string; lines: { key: string; name: string; supplier: string; cases: number; /** For one case, when it was approved. */ price?: number; amount: string; count: number; low: number | null }[] };
/** Part of an approved order: `units` of an item, arriving on a day. `id`: the count it was ordered from. */
export type Coming = { id: string; key: string; units: number; on: string };
/** `coming`: what was approved lately, arrived or not. `arrives`: by supplier, the day an order placed now comes, and how many days after the count that is. Added when it's read.
 *  `order`: the last one approved here, which can be from an older count (orderOf). */
export type OutletStock = { outlet: string; id: string; by: string; at: string; counted: number; notes: string[]; items: StockLine[]; order?: StockOrder; coming?: Coming[]; arrives?: Record<string, { on: string; days: number }> };
/** What was approved from this very count. */
export const orderOf = (o: OutletStock) => (o.order?.id === o.id ? o.order : undefined);

/** Whether the supplier got it. `demo`: the demo's supplier inbox shows it. */
export const sentText = (o: StockOrder, demo: boolean) => (o.email ? (o.email.ok ? "Emailed to the supplier" : "The email to the supplier didn’t go out") : demo ? "The supplier’s email is ready" : "Not sent to the supplier");

export const isLowLine = (i: StockLine) => i.low != null && i.count != null && i.count < i.low;

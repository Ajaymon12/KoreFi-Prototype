// The stock a manager sees: each outlet's latest number for every item, from the counts staff shared.
// Shared by the server (server/stock) and the phone app (mobile/ManagerApp).

/** `count` null: never counted. `at`: when that number was shared, which can be before the last count if it was left out of it. `was`: the number before. */
export type StockLine = { key: string; name: string; unit: string; units: string; place: string; low: number | null; count: number | null; at: string; was: number | null; /** Not here today, in the last count. */ na: boolean };
/** `id`: the count it came from, so sharing a correction isn't a new count. `counted`: how many of the items that count had. */
/** What a manager approved from a count: `amount` in words ("2 cases"), and the count and minimum it was approved on. */
export type StockOrder = { /** The count's id. */ id: string; /** To the supplier, as the manager left it. */ message?: { subject: string; text: string }; at: string; by: string; lines: { key: string; name: string; supplier: string; cases: number; amount: string; count: number; low: number | null }[] };
/** `order`: the last one approved here, which can be from an older count (orderOf). */
export type OutletStock = { outlet: string; id: string; by: string; at: string; counted: number; notes: string[]; items: StockLine[]; order?: StockOrder };
/** What was approved from this very count. */
export const orderOf = (o: OutletStock) => (o.order?.id === o.id ? o.order : undefined);

export const isLowLine = (i: StockLine) => i.low != null && i.count != null && i.count < i.low;

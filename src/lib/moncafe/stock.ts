// The stock a manager sees: each outlet's latest number for every item, from the counts staff shared.
// Shared by the server (server/stock) and the phone app (mobile/ManagerStock).

/** `count` null: never counted. `at`: when that number was shared, which can be before the last count if it was left out of it. `was`: the number before. */
export type StockLine = { key: string; name: string; unit: string; units: string; place: string; low: number | null; count: number | null; at: string; was: number | null; /** Not here today, in the last count. */ na: boolean };
/** `id`: the count it came from, so sharing a correction isn't a new count. `counted`: how many of the items that count had. */
export type OutletStock = { outlet: string; id: string; by: string; at: string; counted: number; notes: string[]; items: StockLine[] };

export const isLowLine = (i: StockLine) => i.low != null && i.count != null && i.count < i.low;

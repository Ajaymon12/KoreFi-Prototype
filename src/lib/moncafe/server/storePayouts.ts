// Each store's payouts from the delivery apps, kept as mc_connections rows of the org (piece "store-payouts"): one per
// month, plus "stores" with the names the reports use. So no new table is needed. Server only.
import { db } from "./db";
import { FileError } from "./files";
import { currentOrg, isDemoOrg } from "./org";
import { PAYOUTS_PIECE } from "./people";
import { byDay, readPayoutFiles } from "./storePayoutFiles";
import { MONEY, PAYOUT_APPS, type PayoutApp, type PayoutLine, type PayoutStore, type StorePayouts } from "../storePayouts";

/** date, store, app, orders, then MONEY in order. Short, because there is a line per day, store and app. */
type Packed = [string, string, PayoutApp, number, ...number[]];
type StoresMeta = { stores: PayoutStore[]; /** The app's name for a store → ours. */ names: Record<string, string> };
type Saved = { id: string; name: string; meta: { lines?: Packed[] } & Partial<StoresMeta> };

const STORES = "stores";
const saved = () => db.select<Saved>("mc_connections", { piece: `eq.${PAYOUTS_PIECE}`, order: "name.asc" });
const pack = (l: PayoutLine): Packed => [l.date, l.store, l.app, l.orders, ...MONEY.map((k) => l[k])];
const unpack = ([date, store, app, orders, ...m]: Packed): PayoutLine => ({ date, store, app, orders, ...(Object.fromEntries(MONEY.map((k, i) => [k, m[i]])) as Record<(typeof MONEY)[number], number>) });

/** Null when no reports have been added. */
export async function storePayouts(): Promise<StorePayouts | null> {
  const rows = await saved();
  const lines = rows.filter((r) => r.name !== STORES).flatMap((r) => (r.meta.lines ?? []).map(unpack));
  if (!lines.length) return null;
  const has = new Set(lines.map((l) => l.store));
  const stores = (rows.find((r) => r.name === STORES)?.meta.stores ?? []).filter((s) => has.has(s.name));
  return { lines, stores, from: lines[0].date, to: lines.at(-1)!.date };
}

/** Replaces what's kept with these reports. `from`–`to`: the days every app's report covers, so totals compare fairly. */
export async function keepPayouts(files: { name: string; text: string }[], given: StoresMeta, from: string, to: string): Promise<{ lines: number; days: number }> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe's payouts are sample data.");
  const all = byDay(readPayoutFiles(files), (s) => {
    const name = given.names[s];
    if (!name || !given.stores.some((x) => x.name === name)) throw new FileError(`“${s}” isn't matched to a store of ${currentOrg().name}.`);
    return name;
  });
  const lines = all.filter((l) => l.date >= from && l.date <= to);
  if (!lines.length || !lines.every((l) => PAYOUT_APPS.includes(l.app))) throw new FileError("There are no payouts in those files for those days.");
  const old = await saved();
  const months = Map.groupBy(lines, (l) => l.date.slice(0, 7));
  const put = async (name: string, meta: Saved["meta"]) => {
    const row = old.find((r) => r.name === name);
    if (row) await db.update("mc_connections", row.id, { meta });
    else await db.insert("mc_connections", { piece: PAYOUTS_PIECE, name, secret: "", meta });
  };
  await put(STORES, given);
  for (const [m, ls] of months) await put(m, { lines: ls.map(pack) });
  for (const r of old) if (r.name !== STORES && !months.has(r.name)) await db.remove("mc_connections", r.id);
  return { lines: lines.length, days: new Set(lines.map((l) => l.date)).size };
}

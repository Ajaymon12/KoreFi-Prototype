// Each store's payouts from the delivery apps, kept as mc_connections rows of the org (piece "store-payouts"): one per
// month, "stores" with the names the reports use, "offers" with DoorDash's marketing results, and "extras" and "checks" (see Extras and Checks). So no new table is needed. Server only.
import { db } from "./db";
import { FileError } from "./files";
import { currentOrg, isDemoOrg } from "./org";
import { PAYOUTS_PIECE } from "./people";
import { POS_ROW } from "./storePos";
import { byDay, readChecks, readExtras, readOfferFiles, readPayoutFiles } from "./storePayoutFiles";
import { MONEY, OFFER_SUMS, PAYOUT_APPS, type Checks, type Extras, type OfferKind, type OfferLine, type OfferSums, type PayoutApp, type PayoutLine, type PayoutStore, type StorePayouts } from "../storePayouts";

/** date, store, app, orders, then MONEY in order. Short, because there is a line per day, store and app. */
type Packed = [string, string, PayoutApp, number, ...number[]];
/** date, store, kind, then OFFER_SUMS in order. */
type PackedOffer = [string, string, OfferKind, ...number[]];
type StoresMeta = { stores: PayoutStore[]; /** The app's name for a store → ours. */ names: Record<string, string> };
type Saved = { id: string; name: string; meta: { foodPct?: number; lines?: Packed[]; offers?: PackedOffer[]; extras?: Extras; checks?: Checks } & Partial<StoresMeta> };

const STORES = "stores";
const OFFERS = "offers";
const EXTRAS = "extras";
const CHECKS = "checks";
const FOOD = "food";
// The stores' POS orders sit beside these, but server/storePos keeps them: new payout reports don't touch them.
const saved = () => db.select<Saved>("mc_connections", { piece: `eq.${PAYOUTS_PIECE}`, name: `neq.${POS_ROW}`, order: "name.asc" });
const pack = (l: PayoutLine): Packed => [l.date, l.store, l.app, l.orders, ...MONEY.map((k) => l[k])];
const unpack = ([date, store, app, orders, ...m]: Packed): PayoutLine => ({ date, store, app, orders, ...(Object.fromEntries(MONEY.map((k, i) => [k, m[i]])) as Record<(typeof MONEY)[number], number>) });
const packOffer = (l: OfferLine): PackedOffer => [l.date, l.store, l.kind, ...OFFER_SUMS.map((k) => l[k])];
const unpackOffer = ([date, store, kind, ...n]: PackedOffer): OfferLine => ({ date, store, kind, ...(Object.fromEntries(OFFER_SUMS.map((k, i) => [k, n[i] ?? 0])) as OfferSums) });

/** Null when no reports have been added. */
export async function storePayouts(): Promise<StorePayouts | null> {
  const rows = await saved();
  const lines = rows.filter((r) => r.name !== STORES).flatMap((r) => (r.meta.lines ?? []).map(unpack));
  if (!lines.length) return null;
  const has = new Set(lines.map((l) => l.store));
  const stores = (rows.find((r) => r.name === STORES)?.meta.stores ?? []).filter((s) => has.has(s.name));
  const [from, to] = [lines[0].date, lines.at(-1)!.date];
  // Only the days the payouts cover, so a period means the same in both parts of the page.
  const offers = (rows.find((r) => r.name === OFFERS)?.meta.offers ?? []).map(unpackOffer).filter((l) => l.date >= from && l.date <= to);
  // The payout report puts DoorDash's fee for running an offer with its ad fees. It's a cost of the offer, so it moves there.
  const fees = new Map<string, number>();
  for (const o of offers) if (o.kind !== "ads" && o.fees) fees.set(`${o.date}|${o.store}`, (fees.get(`${o.date}|${o.store}`) ?? 0) + o.fees);
  for (const l of lines) {
    const fee = l.app === "DoorDash" ? (fees.get(`${l.date}|${l.store}`) ?? 0) : 0;
    l.ads += fee;
    l.promos -= fee;
  }
  return { lines, stores, offers, extras: rows.find((r) => r.name === EXTRAS)?.meta.extras, checks: rows.find((r) => r.name === CHECKS)?.meta.checks, foodPct: rows.find((r) => r.name === FOOD)?.meta.foodPct, from, to };
}

/** A report's store name → ours. One nobody has matched stops the import, so no store's money goes missing. */
const namer = (given: StoresMeta) => (s: string) => {
  const name = given.names[s];
  if (!name || !given.stores.some((x) => x.name === name)) throw new FileError(`“${s}” isn't matched to a store of ${currentOrg().name}.`);
  return name;
};

/** Adds or replaces the row with this name. */
async function put(old: Saved[], name: string, meta: Saved["meta"]) {
  const row = old.find((r) => r.name === name);
  if (row) await db.update("mc_connections", row.id, { meta });
  else await db.insert("mc_connections", { piece: PAYOUTS_PIECE, name, secret: "", meta });
}

/** Replaces the DoorDash offer results with these marketing files. The payouts come first: they hold the store names. */
export async function keepOffers(files: { name: string; text: string }[]): Promise<{ lines: number }> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe's payouts are sample data.");
  const old = await saved();
  const { stores, names } = old.find((r) => r.name === STORES)?.meta ?? {};
  if (!stores || !names) throw new FileError("Add the payout reports first.");
  const offers = readOfferFiles(files, namer({ stores, names }));
  if (!offers.length) throw new FileError("There are no offers in those files.");
  await put(old, OFFERS, { offers: offers.map(packOffer) });
  return { lines: offers.length };
}

/** Keeps what food costs, as a % of menu price. The offers' "back per $1" uses it. */
export async function keepFoodPct(value: unknown): Promise<number> {
  const pct = Math.round(Number(value) * 10) / 10;
  if (typeof value !== "number" || !(pct >= 5 && pct <= 80)) throw new FileError("Food cost has to be between 5% and 80% of menu price.");
  if (isDemoOrg()) throw new FileError("Mon' Cafe's food cost is in its Costs settings.");
  await put(await saved(), FOOD, { foodPct: pct });
  return pct;
}

/** Replaces the checks: the files beside the payout reports, one store's POS orders among them. The payouts come first. */
export async function keepChecks(files: { name: string; text: string }[], payouts: { name: string; text: string }[], posStore: string, from: string, to: string): Promise<Checks> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe's payouts are sample data.");
  const old = await saved();
  const { stores, names } = old.find((r) => r.name === STORES)?.meta ?? {};
  if (!stores || !names) throw new FileError("Add the payout reports first.");
  const checks = readChecks(files, payouts, posStore, namer({ stores, names }), from, to);
  await put(old, CHECKS, { checks });
  return checks;
}

/** Replaces what's kept with these reports. `from`–`to`: the days every app's report covers, so totals compare fairly. */
export async function keepPayouts(files: { name: string; text: string }[], given: StoresMeta, from: string, to: string): Promise<{ lines: number; days: number }> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe's payouts are sample data.");
  const all = byDay(readPayoutFiles(files), namer(given));
  const lines = all.filter((l) => l.date >= from && l.date <= to);
  if (!lines.length || !lines.every((l) => PAYOUT_APPS.includes(l.app))) throw new FileError("There are no payouts in those files for those days.");
  const old = await saved();
  const months = Map.groupBy(lines, (l) => l.date.slice(0, 7));
  const extras = readExtras(files, namer(given), from, to);
  await put(old, STORES, given);
  await put(old, EXTRAS, { extras });
  for (const [m, ls] of months) await put(old, m, { lines: ls.map(pack) });
  for (const r of old) if (![STORES, OFFERS, EXTRAS, CHECKS, FOOD].includes(r.name) && !months.has(r.name)) await db.remove("mc_connections", r.id);
  return { lines: lines.length, days: new Set(lines.map((l) => l.date)).size };
}

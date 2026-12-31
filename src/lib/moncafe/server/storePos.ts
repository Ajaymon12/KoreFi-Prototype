// Each store's POS orders, kept as one mc_connections row of the org ("pos", beside its payouts). Server only.
import { db } from "./db";
import { FileError } from "./files";
import { isDemoOrg } from "./org";
import { PAYOUTS_PIECE } from "./people";
import type { PosDay, StorePos } from "../storePos";

export const POS_ROW = "pos";
/** date, channel, orders, sales, discounts. Short, because there is a line per day, store and channel. */
type Packed = [string, string, number, number, number];
type Saved = { id: string; meta: { pos?: { store: string; sample: boolean; days: Packed[] }[] } };
const row = async () => (await db.select<Saved>("mc_connections", { piece: `eq.${PAYOUTS_PIECE}`, name: `eq.${POS_ROW}` }))[0];

export async function storePos(): Promise<StorePos[]> {
  return ((await row())?.meta.pos ?? []).map((s) => ({ ...s, days: s.days.map(([date, channel, orders, sales, discounts]): PosDay => ({ date, channel, orders, sales, discounts })) }));
}

/** Adds these stores' POS orders, or replaces them. Sample figures never replace a store's real ones. */
export async function keepPos(given: StorePos[]): Promise<void> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe's payouts are sample data.");
  const old = await row();
  const all = new Map((old?.meta.pos ?? []).map((s) => [s.store, s]));
  for (const s of given) {
    if (s.sample && all.get(s.store)?.sample === false) continue;
    all.set(s.store, { store: s.store, sample: s.sample, days: s.days.map((d) => [d.date, d.channel, d.orders, d.sales, d.discounts]) });
  }
  const meta = { pos: [...all.values()] };
  if (old) await db.update("mc_connections", old.id, { meta });
  else await db.insert("mc_connections", { piece: PAYOUTS_PIECE, name: POS_ROW, secret: "", meta });
}

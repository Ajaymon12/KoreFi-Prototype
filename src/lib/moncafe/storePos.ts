// Each store's own POS (Toast) orders by day and channel, and how they compare with what the delivery apps reported.
// Money is in cents.
import { addUp, PAYOUT_APPS, type PayoutLine } from "./storePayouts";

/** `sales` is after discounts, as Toast shows it; `discounts` is what came off. */
export type PosDay = { date: string; channel: string; orders: number; sales: number; discounts: number };
export type StorePos = { store: string; /** Made-up figures, standing in until the store's Toast export arrives. */ sample: boolean; days: PosDay[] };

export const DINE_IN = "In store, dine in";
export const TAKE_OUT = "In store, take out";
export const ONLINE = "Own online orders";

/**
 * One store's POS beside the apps for the same days. The apps report sales before discounts and the POS after them, so
 * the POS discounts are added back first. `difference`: POS minus app. Null when the POS has nothing for those days.
 */
export function posAgainstApps(pos: StorePos, lines: PayoutLine[], from: string, to: string) {
  const inside = (l: { date: string }) => l.date >= from && l.date <= to;
  const days = pos.days.filter(inside);
  if (!days.length) return null;
  const channels = [...Map.groupBy(days, (d) => d.channel)]
    .map(([channel, ds]) => ({
      channel,
      orders: ds.reduce((n, d) => n + d.orders, 0),
      sales: ds.reduce((n, d) => n + d.sales, 0),
      discounts: ds.reduce((n, d) => n + d.discounts, 0),
    }))
    .sort((a, b) => b.sales - a.sales);
  const mine = lines.filter((l) => l.store === pos.store && inside(l));
  const apps = PAYOUT_APPS.flatMap((app) => {
    const theirs = addUp(mine.filter((l) => l.app === app));
    const ours = channels.find((x) => x.channel === app) ?? { orders: 0, sales: 0, discounts: 0 };
    if (!theirs.orders && !ours.orders) return [];
    const posSales = ours.sales + ours.discounts;
    return [{ app, posOrders: ours.orders, appOrders: theirs.orders, posSales, appSales: theirs.sales, difference: posSales - theirs.sales, paid: theirs.paid }];
  });
  return { store: pos.store, sample: pos.sample, channels, apps };
}
export type PosAgainstApps = NonNullable<ReturnType<typeof posAgainstApps>>;
export type Compared = Omit<PosAgainstApps["apps"][number], "app">;

export function addCompared(all: Compared[]): Compared {
  const t: Compared = { posOrders: 0, appOrders: 0, posSales: 0, appSales: 0, difference: 0, paid: 0 };
  for (const x of all) for (const k of Object.keys(t) as (keyof Compared)[]) t[k] += x[k];
  return t;
}

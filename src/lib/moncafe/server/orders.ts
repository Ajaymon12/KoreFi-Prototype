// Mon' Cafe's delivery orders, one by one: each day's app totals (server/data → dayFor) split into orders with items,
// promotion, commission and error charge, to the cent. Deterministic, like the totals. Used by the sheet export
// (scripts/moncafe-sheets.ts) and the Payout reconciliation agent (server/payouts).

import { MENU, type MenuItem } from "../menu";
import { MONCAFE_OUTLETS, dayFor, noise } from "./data";

type Item = MenuItem;

/** Delivery menus run about 15% above in store, rounded to the nickel. */
export const appPrice = (i: Item) => Math.round(i.price * 1.15 * 20) / 20;
export const cents = (n: number) => Math.round(n * 100);

/** Splits `total` cents over `weights` exactly (largest remainders get the leftover cents). */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k][1]]++;
  return out;
}

/** 32-bit hash, for order ids. */
export function hash32(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A menu item picked by popularity (some items do better on delivery, breakfast does better in the morning). */
export function pick(seed: string, hour: number, delivery: boolean): Item {
  const w = MENU.map((i) => i.pop * (delivery && ["Breakfast", "Sandwiches", "Salads"].includes(i.category) ? 1.8 : 1) * (hour < 11 ? (i.category === "Breakfast" || i.category === "Bakery" ? 1.6 : 1) : i.category === "Sandwiches" || i.category === "Salads" ? 1.8 : 1));
  let r = noise(seed) * w.reduce((s, x) => s + x, 0);
  for (let k = 0; k < MENU.length; k++) if ((r -= w[k]) <= 0) return MENU[k];
  return MENU[MENU.length - 1];
}

export const APPS = ["DoorDash", "Uber Eats", "Grubhub"] as const;
const REASONS = ["Missing item", "Wrong item", "Order cancelled"];
export type Order = { id: string; app: string; outlet: string; date: string; minute: number; items: Item[]; itemsC: number; promo: number; net: number; commission: number; error: number; reason: string };

/** Minute of the day: a breakfast peak (~8:30), a lunch peak (~12:30) and a thin afternoon, 7:00–19:00. */
function minuteOf(seed: string) {
  const r = noise(`${seed}|when`);
  const j = noise(`${seed}|jitter`);
  const m = r < 0.38 ? 8.5 * 60 + (j - 0.5) * 150 : r < 0.8 ? 12.5 * 60 + (j - 0.5) * 150 : 14 * 60 + j * 300;
  return Math.min(19 * 60 - 1, Math.max(7 * 60, Math.round(m)));
}

/** Every delivery order on these days (ISO dates), in time order. */
export function deliveryOrders(days: string[]): Order[] {
  const orders: Order[] = [];

  const usedIds = new Set<string>();
  /** Ids in each app's own style, unique across the sheet (Uber Eats' 5-character ids would otherwise repeat). */
  function orderId(app: string, seed: string): string {
    const h = hash32(seed);
    const id = app === "DoorDash" ? `#${h.toString(16).toUpperCase().padStart(8, "0")}` : app === "Uber Eats" ? (h % 0xfffff).toString(16).toUpperCase().padStart(5, "0") : String(100000000 + (h % 900000000));
    if (usedIds.has(id)) return orderId(app, `${seed}'`);
    usedIds.add(id);
    return id;
  }

  for (const date of days)
    for (const outlet of MONCAFE_OUTLETS) {
      const day = dayFor(date, outlet);
      for (const app of APPS) {
        const c = day.find((x) => x.channel === app)!;
        const gross = cents(c.gross);
        const base = `${date}|${outlet}|${app}`;
        const ticket = (gross / c.orders) * 1.03; // baskets run ~3% over what's paid: the promotions
        const list: Order[] = Array.from({ length: c.orders }, (_, k) => {
          const seed = `${base}|${k}`;
          const minute = minuteOf(seed);
          const want = ticket * (0.55 + 0.9 * noise(`${seed}|size`));
          const items: Item[] = [];
          for (let j = 0; items.length < 1 || (items.reduce((s, i) => s + cents(appPrice(i)), 0) < want && items.length < 8); j++) items.push(pick(`${seed}|${j}`, Math.floor(minute / 60), true));
          return { id: orderId(app, seed), app, outlet, date, minute, items, itemsC: 0, promo: 0, net: 0, commission: 0, error: 0, reason: "" };
        });
        list.forEach((o) => (o.itemsC = o.items.reduce((s, i) => s + cents(appPrice(i)), 0)));
        // Top up the smallest baskets until the items cover what the app paid out on gross.
        for (let k = 0; list.reduce((s, o) => s + o.itemsC, 0) < gross; k++) {
          const o = list[k % list.length];
          const extra = pick(`${base}|top|${k}`, Math.floor(o.minute / 60), true);
          o.items.push(extra);
          o.itemsC += cents(appPrice(extra));
        }
        // Baskets overshoot (the last item tips them over), so trim the biggest until promotions are ~4% at most.
        let total = list.reduce((s, o) => s + o.itemsC, 0);
        while (total - gross > gross * 0.04) {
          const o = list.reduce((a, b) => (b.items.length > a.items.length ? b : a));
          const c = o.items.length > 1 ? cents(appPrice(o.items[o.items.length - 1])) : Infinity;
          if (total - c < gross) break;
          o.items.pop();
          o.itemsC -= c;
          total -= c;
        }
        // Promotions (the gap between menu prices and gross) go to about a third of the orders.
        const over = list.reduce((s, o) => s + o.itemsC, 0) - gross;
        const promoW = list.map((o, k) => (noise(`${base}|${k}|promo`) < 0.33 ? o.itemsC : 0));
        split(over, promoW.some((w) => w) ? promoW : list.map((o) => o.itemsC)).forEach((p, k) => (list[k].promo = p));
        list.forEach((o) => (o.net = o.itemsC - o.promo));
        split(cents(c.fees), list.map((o) => o.net)).forEach((f, k) => (list[k].commission = f));
        // The day's error charges land on one or two orders.
        const err = cents(c.errorCharges);
        if (err > 0) {
          const n = Math.min(list.length, noise(`${base}|errs`) < 0.6 ? 1 : 2);
          const hit = Array.from({ length: n }, (_, k) => Math.floor(noise(`${base}|err|${k}`) * list.length));
          const uniq = [...new Set(hit)];
          split(err, uniq.map(() => 1)).forEach((e, k) => {
            const o = list[uniq[k]];
            o.error += e;
            o.reason = REASONS[Math.floor(noise(`${base}|reason|${k}`) * REASONS.length)];
          });
        }
        orders.push(...list);
      }
    }

  orders.sort((a, b) => a.date.localeCompare(b.date) || a.minute - b.minute || a.outlet.localeCompare(b.outlet) || a.app.localeCompare(b.app));
  return orders;
}

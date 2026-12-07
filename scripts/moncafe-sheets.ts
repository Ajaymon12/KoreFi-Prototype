// Mon' Cafe's last-month spreadsheets, for uploading to Google Sheets and reading back through
// Integrations → Google Sheets:
//   exports/moncafe/moncafe-toast-sales-YYYY-MM.csv      Toast product mix: in store + website, by day, outlet and item
//   exports/moncafe/moncafe-delivery-orders-YYYY-MM.csv  one row per DoorDash / Uber Eats / Grubhub order
// Both split the same per-day totals the agents read (lib/moncafe/server/data → dayFor), so a sheet's sums equal
// KoreFi's "Get Sales Report" to the cent:
//   Toast "Net sales" = KoreFi gross · "Processing fees" = fees · "Net after fees" = net
//   Delivery "Net subtotal" = gross · "Commission" = fees · "Error charge" = errorCharges · "Payout" = net
// Deterministic: the same month always gives the same files.  Run: npx tsx scripts/moncafe-sheets.ts [YYYY-MM-DD]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MONCAFE_OUTLETS, dayFor, noise, salesReport } from "../src/lib/moncafe/server/data";

const now = new Date(`${process.argv[2] ?? "2026-12-03"}T12:00:00Z`);
const month = salesReport("last_month", now);
const days: string[] = [];
for (let t = Date.parse(`${month.from}T00:00:00Z`); t <= Date.parse(`${month.to}T00:00:00Z`); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));

// ───────── Menu ─────────

type Item = { name: string; category: string; price: number; pop: number };
const MENU: Item[] = [
  ["Espresso", "Coffee", 3.25, 4],
  ["Americano", "Coffee", 3.75, 8],
  ["Latte", "Coffee", 4.75, 14],
  ["Oat latte", "Coffee", 5.25, 9],
  ["Cappuccino", "Coffee", 4.5, 8],
  ["Mocha", "Coffee", 5.25, 5],
  ["Chai latte", "Tea", 4.95, 5],
  ["Matcha latte", "Tea", 5.5, 5],
  ["Earl Grey", "Tea", 3.25, 2],
  ["Iced latte", "Cold drinks", 5.25, 8],
  ["Cold brew", "Cold drinks", 4.75, 6],
  ["Fresh orange juice", "Cold drinks", 4.5, 3],
  ["Sparkling water", "Cold drinks", 2.75, 2],
  ["Butter croissant", "Bakery", 3.75, 9],
  ["Almond croissant", "Bakery", 4.5, 6],
  ["Pain au chocolat", "Bakery", 4.25, 5],
  ["Blueberry muffin", "Bakery", 3.75, 4],
  ["Cinnamon roll", "Bakery", 4.25, 4],
  ["Chocolate chip cookie", "Bakery", 2.95, 4],
  ["Avocado toast", "Breakfast", 9.5, 6],
  ["Breakfast burrito", "Breakfast", 9.95, 6],
  ["Egg & cheese croissant", "Breakfast", 7.95, 6],
  ["Yogurt parfait", "Breakfast", 6.5, 3],
  ["Turkey pesto panini", "Sandwiches", 11.5, 5],
  ["Caprese sandwich", "Sandwiches", 10.5, 4],
  ["Chicken club", "Sandwiches", 12.25, 4],
  ["Kale Caesar", "Salads", 10.95, 3],
  ["Quinoa bowl", "Salads", 11.95, 3],
].map(([name, category, price, pop]) => ({ name, category, price, pop }) as Item);

/** Delivery menus run about 15% above in store, rounded to the nickel. */
const appPrice = (i: Item) => Math.round(i.price * 1.15 * 20) / 20;
const cents = (n: number) => Math.round(n * 100);
const money = (c: number) => (c / 100).toFixed(2);

/** Splits `total` cents over `weights` exactly (largest remainders get the leftover cents). */
function split(total: number, weights: number[]): number[] {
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
function hash32(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A menu item picked by popularity (some items do better on delivery, breakfast does better in the morning). */
function pick(seed: string, hour: number, delivery: boolean): Item {
  const w = MENU.map((i) => i.pop * (delivery && ["Breakfast", "Sandwiches", "Salads"].includes(i.category) ? 1.8 : 1) * (hour < 11 ? (i.category === "Breakfast" || i.category === "Bakery" ? 1.6 : 1) : i.category === "Sandwiches" || i.category === "Salads" ? 1.8 : 1));
  let r = noise(seed) * w.reduce((s, x) => s + x, 0);
  for (let k = 0; k < MENU.length; k++) if ((r -= w[k]) <= 0) return MENU[k];
  return MENU[MENU.length - 1];
}

function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

// ───────── Toast: product mix by day, outlet and channel ─────────

const toast: (string | number)[][] = [["Date", "Outlet", "Channel", "Category", "Item", "Unit price", "Qty sold", "Gross sales", "Discounts", "Net sales", "Processing fees", "Net after fees"]];
const toastTotals = new Map<string, { gross: number; fees: number }>();

for (const date of days)
  for (const outlet of MONCAFE_OUTLETS)
    for (const channel of ["In store", "Website"] as const) {
      const c = dayFor(date, outlet).find((x) => x.channel === channel)!;
      const net = cents(c.gross);
      const fees = cents(c.fees);
      // Item revenue by popularity with a bit of outlet/channel/day character; whole quantities priced at the menu.
      const weights = MENU.map((i) => i.pop * i.price * (channel === "Website" && ["Breakfast", "Sandwiches", "Salads"].includes(i.category) ? 1.6 : 1) * (0.75 + 0.5 * noise(`${outlet}|${channel}|${i.name}`)) * (0.7 + 0.6 * noise(`${date}|${outlet}|${channel}|${i.name}`)));
      const target = split(Math.round(net * 1.025), weights); // gross runs ~2.5% over net: the discounts
      const qty = MENU.map((i, k) => Math.round(target[k] / cents(i.price)));
      const top = weights.indexOf(Math.max(...weights));
      const sumOf = () => MENU.reduce((s, i, k) => s + qty[k] * cents(i.price), 0);
      while (sumOf() < net) qty[top]++;
      // Rounding can overshoot on a small day: trim the most-sold item while discounts stay under ~5%.
      for (let k = qty.indexOf(Math.max(...qty)); sumOf() - net > net * 0.05 && sumOf() - cents(MENU[k].price) >= net; k = qty.indexOf(Math.max(...qty))) qty[k]--;
      const gross = MENU.map((i, k) => qty[k] * cents(i.price));
      const discounts = split(gross.reduce((s, x) => s + x, 0) - net, gross);
      const netSales = gross.map((g, k) => g - discounts[k]);
      const itemFees = split(fees, netSales);
      MENU.forEach((i, k) => qty[k] && toast.push([date, outlet, channel, i.category, i.name, i.price.toFixed(2), qty[k], money(gross[k]), money(discounts[k]), money(netSales[k]), money(itemFees[k]), money(netSales[k] - itemFees[k])]));
      const t = toastTotals.get(`${outlet}|${channel}`) ?? { gross: 0, fees: 0 };
      toastTotals.set(`${outlet}|${channel}`, { gross: t.gross + net, fees: t.fees + fees });
    }

// ───────── Delivery apps: one row per order ─────────

const APPS = ["DoorDash", "Uber Eats", "Grubhub"] as const;
const REASONS = ["Missing item", "Wrong item", "Order cancelled"];
type Order = { id: string; app: string; outlet: string; date: string; minute: number; items: Item[]; itemsC: number; promo: number; net: number; commission: number; error: number; reason: string };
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

/** Minute of the day: a breakfast peak (~8:30), a lunch peak (~12:30) and a thin afternoon, 7:00–19:00. */
function minuteOf(seed: string) {
  const r = noise(`${seed}|when`);
  const j = noise(`${seed}|jitter`);
  const m = r < 0.38 ? 8.5 * 60 + (j - 0.5) * 150 : r < 0.8 ? 12.5 * 60 + (j - 0.5) * 150 : 14 * 60 + j * 300;
  return Math.min(19 * 60 - 1, Math.max(7 * 60, Math.round(m)));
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
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const itemsText = (items: Item[]) => {
  const counts = new Map<string, number>();
  items.forEach((i) => counts.set(i.name, (counts.get(i.name) ?? 0) + 1));
  return [...counts].map(([n, q]) => `${q}× ${n}`).join("; ");
};
const delivery: (string | number)[][] = [["Order ID", "App", "Outlet", "Date", "Time", "Items", "Item count", "Items subtotal", "Promotion", "Net subtotal", "Commission", "Error charge", "Error reason", "Payout", "Status"]];
for (const o of orders)
  delivery.push([o.id, o.app, o.outlet, o.date, hhmm(o.minute), itemsText(o.items), o.items.length, money(o.itemsC), money(o.promo), money(o.net), money(o.commission), money(o.error), o.reason, money(o.net - o.commission - o.error), o.error ? "Error charge" : "Delivered"]);

// ───────── Write, then check against KoreFi's own report ─────────

const dir = join(process.cwd(), "exports", "moncafe");
mkdirSync(dir, { recursive: true });
const ym = month.from.slice(0, 7);
const toastFile = join(dir, `moncafe-toast-sales-${ym}.csv`);
const deliveryFile = join(dir, `moncafe-delivery-orders-${ym}.csv`);
writeFileSync(toastFile, toCsv(toast));
writeFileSync(deliveryFile, toCsv(delivery));

let bad = 0;
const lines: string[] = [];
for (const o of month.outlets)
  for (const ch of o.byChannel) {
    const want = { gross: cents(ch.gross), fees: cents(ch.fees), err: cents(ch.errorCharges), net: cents(ch.net), orders: ch.orders };
    let got: typeof want;
    if (ch.channel === "In store" || ch.channel === "Website") {
      const t = toastTotals.get(`${o.outlet}|${ch.channel}`)!;
      got = { gross: t.gross, fees: t.fees, err: 0, net: t.gross - t.fees, orders: ch.orders };
    } else {
      const x = orders.filter((y) => y.outlet === o.outlet && y.app === ch.channel);
      const s = (f: (y: Order) => number) => x.reduce((a, y) => a + f(y), 0);
      got = { gross: s((y) => y.net), fees: s((y) => y.commission), err: s((y) => y.error), net: s((y) => y.net - y.commission - y.error), orders: x.length };
    }
    const ok = (Object.keys(want) as (keyof typeof want)[]).every((k) => want[k] === got[k]);
    if (!ok) bad++;
    lines.push(`${ok ? "✓" : "✗"} ${o.outlet.padEnd(15)} ${ch.channel.padEnd(10)} gross ${money(got.gross).padStart(10)}  fees ${money(got.fees).padStart(9)}  net ${money(got.net).padStart(10)}  orders ${String(got.orders).padStart(5)}${ok ? "" : `   (KoreFi: gross ${money(want.gross)} fees ${money(want.fees)} err ${money(want.err)} net ${money(want.net)} orders ${want.orders})`}`);
  }
const negative = orders.filter((o) => o.net - o.commission - o.error < 0).length;
console.log(`Mon' Cafe, ${month.label} (${month.from} – ${month.to})\n`);
console.log(lines.join("\n"));
console.log(`\n${toastFile}\n  ${toast.length - 1} rows`);
console.log(`${deliveryFile}\n  ${delivery.length - 1} orders${negative ? `, ${negative} with a negative payout` : ""}`);
console.log(`\nTotal gross ${money(cents(month.totals.gross))}, net ${money(cents(month.totals.net))}. ${bad ? `${bad} outlet/channel totals DON'T match KoreFi.` : "Every outlet/channel matches KoreFi's sales report to the cent."}`);
process.exit(bad || negative ? 1 : 0);

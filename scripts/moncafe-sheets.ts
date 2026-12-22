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
import { MENU, type MenuItem } from "../src/lib/moncafe/menu";
import { APPS, cents, deliveryOrders, split, type Order } from "../src/lib/moncafe/server/orders";

const now = new Date(`${process.argv[2] ?? "2026-12-03"}T12:00:00Z`);
const month = salesReport("last_month", now);
const days: string[] = [];
for (let t = Date.parse(`${month.from}T00:00:00Z`); t <= Date.parse(`${month.to}T00:00:00Z`); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));

// ───────── Menu ─────────

type Item = MenuItem;
const money = (c: number) => (c / 100).toFixed(2);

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

const orders = deliveryOrders(days);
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

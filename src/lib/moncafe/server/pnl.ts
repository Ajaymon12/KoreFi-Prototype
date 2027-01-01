// Mon' Cafe's daily P&L (korefi → Build P&L), from the two Google Sheets the flow reads:
//   Toast product mix, one row per day/outlet/channel/item: Gross sales, Discounts, Processing fees
//   Delivery orders, one row per order: Items subtotal, Promotion, Commission, Error charge
// Same lines as the P&L page (components/finance/PnlTable): Sales − promos − card fees − commission − chargebacks =
// Net after fees; − food (owner's setting, % of sales after promos) = kept; − staff (% of sales, or a fixed amount per
// store per month spread over its days; all channels only) = profit.
// The day is the latest date in the rows; the comparison is the same day a week before.

import { toIsoDay } from "./sheets";
import { usd } from "./data";
import { restaurantName } from "./org";

type Row = Record<string, string>;
type Money = { sales: number; promos: number; cardFees: number; commission: number; chargebacks: number };
type Bucket = Money & { orders: number };

const CHANNEL_ORDER = ["In store", "Website", "DoorDash", "Uber Eats", "Grubhub"];
const num = (s: string | undefined) => {
  const n = Number(String(s ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const empty = (): Bucket => ({ sales: 0, promos: 0, cardFees: 0, commission: 0, chargebacks: 0, orders: 0 });
const add = (m: Map<string, Bucket>, key: string, x: Partial<Bucket>) => {
  const b = m.get(key) ?? empty();
  (Object.keys(x) as (keyof Bucket)[]).forEach((k) => (b[k] += x[k] ?? 0));
  m.set(key, b);
};
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** "2× Oat latte; 1× Almond croissant" → [[2, "Oat latte"], [1, "Almond croissant"]] */
function basket(text: string): [number, string][] {
  return text
    .split(";")
    .map((p) => /^\s*(\d+)\s*[×x]\s*(.+?)\s*$/i.exec(p))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [Number(m[1]), m[2]]);
}

function day(toast: Row[], delivery: Row[], iso: string, prices: Map<string, number>) {
  const channels = new Map<string, Bucket>();
  const outlets = new Map<string, Bucket>();
  const items = new Map<string, Bucket>();
  for (const r of toast) {
    if (toIsoDay(r.Date) !== iso) continue;
    const x = { sales: num(r["Gross sales"]), promos: num(r.Discounts), cardFees: num(r["Processing fees"]) };
    add(channels, r.Channel, x);
    add(outlets, r.Outlet, x);
    add(items, r.Item, x);
  }
  for (const r of delivery) {
    if (toIsoDay(r.Date) !== iso) continue;
    const x = { sales: num(r["Items subtotal"]), promos: num(r.Promotion), commission: num(r.Commission), chargebacks: num(r["Error charge"]), orders: 1 };
    add(channels, r.App, x);
    add(outlets, r.Outlet, x);
    // An order's money split over its items by menu price (the Toast sheet's), so items carry their share of fees.
    const b = basket(r.Items);
    const w = b.map(([q, n]) => q * (prices.get(n) ?? 1));
    const total = w.reduce((s, v) => s + v, 0) || 1;
    b.forEach(([, n], k) => {
      const f = w[k] / total;
      add(items, n, { sales: x.sales * f, promos: x.promos * f, commission: x.commission * f, chargebacks: x.chargebacks * f });
    });
  }
  return { channels, outlets, items };
}

function lines(b: Bucket, foodPct: number) {
  const net = b.sales - b.promos - b.cardFees - b.commission - b.chargebacks;
  const food = ((b.sales - b.promos) * foodPct) / 100;
  const kept = net - food;
  return { sales: r2(b.sales), promos: r2(b.promos), cardFees: r2(b.cardFees), commission: r2(b.commission), chargebacks: r2(b.chargebacks), net: r2(net), food: r2(food), kept: r2(kept), keptPct: b.sales ? Math.round((kept / b.sales) * 1000) / 10 : 0, orders: b.orders };
}

const change = (now: number, before: number | undefined) => (before ? Math.round(((now - before) / Math.abs(before)) * 1000) / 10 : null);
const arrow = (c: number | null) => (c == null ? "" : c > 0.5 ? `▲ ${Math.round(c)}%` : c < -0.5 ? `▼ ${Math.round(-c)}%` : "➖ flat");

export function buildPnl(toastIn: unknown, deliveryIn: unknown, opts: { foodPct: number; staff: { mode: "pct" | "month"; value: number }; now?: Date }) {
  const toast = (Array.isArray(toastIn) ? toastIn : []) as Row[];
  const delivery = (Array.isArray(deliveryIn) ? deliveryIn : []) as Row[];
  if (!toast.length && !delivery.length) throw new Error("Both sheets came back empty. Check the two Google Sheets steps before this one.");
  if (toast.length && !("Gross sales" in toast[0])) throw new Error(`The Toast sheet needs Date, Outlet, Channel, Item, Gross sales, Discounts and Processing fees columns. It has: ${Object.keys(toast[0]).join(", ")}.`);
  if (delivery.length && !("Items subtotal" in delivery[0])) throw new Error(`The delivery sheet needs Date, App, Outlet, Items, Items subtotal, Promotion, Commission and Error charge columns. It has: ${Object.keys(delivery[0]).join(", ")}.`);

  const dates = [...toast, ...delivery].map((r) => toIsoDay(r.Date)).filter((d): d is string => !!d).sort();
  const iso = dates.at(-1)!;
  const before = new Date(Date.parse(`${iso}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
  const prices = new Map(toast.map((r) => [r.Item, num(r["Unit price"])]));
  const { foodPct, staff: staffSetting } = opts;
  /** A fixed monthly amount is per store, spread evenly over that month's days. */
  const daysInMonth = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
  const staffFor = (salesAfterPromos: number, stores: number, d: string) => (staffSetting.mode === "pct" ? (salesAfterPromos * staffSetting.value) / 100 : (staffSetting.value * stores) / daysInMonth(d));
  const staffText = staffSetting.mode === "pct" ? `${staffSetting.value}% of sales` : `$${Math.round(staffSetting.value).toLocaleString("en-US")} a month per store`;
  const now = opts.now ?? new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const latest = iso !== `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`;

  const a = day(toast, delivery, iso, prices);
  const b = day(toast, delivery, before, prices);
  const sumOf = (m: Map<string, Bucket>) => [...m.values()].reduce((s, x) => ({ sales: s.sales + x.sales, promos: s.promos + x.promos, cardFees: s.cardFees + x.cardFees, commission: s.commission + x.commission, chargebacks: s.chargebacks + x.chargebacks, orders: s.orders + x.orders }), empty());
  const total = (m: Map<string, Bucket>, stores: number, d: string) => {
    const all = sumOf(m);
    const l = lines(all, foodPct);
    const staff = r2(staffFor(all.sales - all.promos, stores, d));
    const profit = r2(l.kept - staff);
    return { ...l, staff, profit, margin: all.sales ? Math.round((profit / all.sales) * 1000) / 10 : 0, deliveryOrders: all.orders };
  };
  const totals = total(a.channels, a.outlets.size, iso);
  const lastWeek = b.channels.size ? total(b.channels, b.outlets.size, before) : null;

  const withChange = (m: Map<string, Bucket>, mb: Map<string, Bucket>) =>
    [...m].map(([name, x]) => {
      const l = lines(x, foodPct);
      const prev = mb.get(name);
      const prevKept = prev ? lines(prev, foodPct).kept : undefined;
      return { name, ...l, lastWeekKept: prevKept ?? null, change: change(l.kept, prevKept) };
    });
  const byChannel = withChange(a.channels, b.channels).sort((x, y) => CHANNEL_ORDER.indexOf(x.name) - CHANNEL_ORDER.indexOf(y.name));
  const byOutlet = withChange(a.outlets, b.outlets).sort((x, y) => y.kept - x.kept);
  const items = withChange(a.items, b.items).filter((x) => x.sales >= 20);
  const topItems = [...items].sort((x, y) => y.kept - x.kept).slice(0, 5);
  const bottomItems = [...items].sort((x, y) => x.keptPct - y.keptPct).slice(0, 3);
  const totalChange = change(totals.profit, lastWeek?.profit);

  return {
    restaurant: restaurantName(),
    day: iso,
    dayLabel: dayLabel(iso),
    compareDay: before,
    compareLabel: dayLabel(before),
    latest,
    settings: { foodPct, staff: staffSetting, staffText, note: "Food and staff are estimates from your cost settings, not invoices or payroll." },
    totals,
    lastWeek,
    byChannel,
    byOutlet,
    topItems,
    bottomItems,
    // Ready-made lines for the Telegram message.
    fmt: {
      day: dayLabel(iso),
      dayNote: latest ? `\n⚠️ Yesterday isn't in the sheets yet, so this is their latest day.` : "",
      sales: usd(totals.sales),
      net: usd(totals.net),
      kept: usd(totals.kept),
      profit: usd(totals.profit),
      margin: `${totals.margin}%`,
      fees: usd(totals.promos + totals.cardFees + totals.commission + totals.chargebacks),
      vsLastWeek: lastWeek ? `${arrow(totalChange)} vs ${dayLabel(before)} (${usd(lastWeek.profit)})` : `No data for ${dayLabel(before)} to compare with`,
      channels: byChannel.map((c) => `• ${c.name}: ${usd(c.kept)} kept of ${usd(c.sales)} (${pct(c.sales ? c.kept / c.sales : 0)})${c.change != null ? ` ${arrow(c.change)}` : ""}`).join("\n"),
      outlets: byOutlet.map((o, i) => `${i + 1}. ${o.name}: ${usd(o.kept)} kept (${pct(o.sales ? o.kept / o.sales : 0)})${o.change != null ? ` ${arrow(o.change)}` : ""}`).join("\n"),
      topItems: topItems.map((x) => `• ${x.name}: ${usd(x.kept)} kept`).join("\n"),
      bottomItems: bottomItems.map((x) => `• ${x.name}: keeps ${pct(x.sales ? x.kept / x.sales : 0)} of ${usd(x.sales)}`).join("\n"),
      costs: `Food ${foodPct}% of sales · Staff ${staffText} (your settings; message “costs” to change)`,
    },
  };
}

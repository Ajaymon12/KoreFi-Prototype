// Reads the delivery apps' own payout exports into a line per day, store and app (lib/moncafe/storePayouts). Plain code,
// no AI. Order numbers and customers are only used to add up, never kept. Server only.
//   DoorDash: Financial report, "detailed transactions"
//   Uber Eats: Payments report, "order details" (a line of explanations sits above the column names)
//   Grubhub: Transactions export
import { FileError } from "./files";
import { parseCsv } from "./sheets";
import { MONEY, noSums, type PayoutApp, type PayoutLine, type PayoutSums } from "../storePayouts";

type Row = Record<string, string>;
/** One row of a report, with the store named as the app names it. */
export type RawLine = { app: PayoutApp; date: string; store: string } & PayoutSums;

const c = (v: string | undefined) => {
  const s = (v ?? "").replace(/[$,\s]/g, "");
  if (!s || s === "NULL") return 0;
  const n = Number(s);
  if (!Number.isFinite(n)) throw new FileError(`“${v}” isn't an amount.`);
  return Math.round(n * 100);
};
/** What's left once the named parts are taken from what was paid, so every line adds up. */
const line = (app: PayoutApp, date: string, store: string, orders: number, m: Omit<PayoutSums, "orders" | "other">): RawLine => ({ app, date, store, orders, ...m, other: m.paid - m.sales - m.commission - m.promos - m.ads - m.refunds });
const starts = (r: Row, name: string) => r[Object.keys(r).find((k) => k.startsWith(name)) ?? ""];

function doordash(r: Row): RawLine {
  const sales = c(r["Subtotal"]);
  return line("DoorDash", r["Timestamp local date"], r["Store name"], r["Transaction type"] === "Order" && sales > 0 ? 1 : 0, {
    sales,
    commission: c(r["Commission"]),
    promos: c(starts(r, "Customer discounts from marketing | (funded by you")),
    ads: c(starts(r, "Marketing fees")),
    refunds: c(r["Error charges"]) + c(r["Adjustments"]),
    paid: c(r["Net total"]),
  });
}

function uber(r: Row): RawLine {
  const [d, m, y] = r["Order date"].split("/");
  const sales = c(r["Sales (excl. tax)"]);
  const other = r["Other payments description"];
  return line("Uber Eats", `${y}-${m}-${d}`, r["Shop name"], sales > 0 ? 1 : 0, {
    sales,
    commission: c(r["Marketplace Fee"]),
    promos: c(r["Offers on items (incl. tax)"]) - c(r["Tax on offers on items"]) + c(r["Delivery offer redemptions (incl. tax)"]) - c(r["Tax on delivery offer redemptions"]) + c(r["Offer Redemption Fee"]) + c(r["Marketing adjustment"]),
    ads: other === "Ad spend" ? c(r["Other payments"]) : 0,
    refunds: c(r["Chargeback amount"]) + (other === "Restaurant refunds" ? c(r["Other payments"]) : 0),
    paid: c(r["Total payout"]),
  });
}

function grubhub(r: Row): RawLine {
  const type = r["transaction_type"];
  const sale = type === "Prepaid Order" || type === "Cancellation";
  const sales = sale ? c(r["subtotal"]) : 0;
  return line("Grubhub", r["order_date"] || r["transaction_date"], r["store_name"], type === "Prepaid Order" ? 1 : type === "Cancellation" ? -1 : 0, {
    sales,
    commission: c(r["commission"]) + c(r["delivery_commission"]) + c(r["gh_plus_commission"]) + c(r["processing_fee"]),
    promos: c(r["merchant_funded_promotion"]) + c(r["merchant_funded_loyalty"]),
    ads: 0,
    refunds: sale ? 0 : c(r["merchant_net_total"]),
    paid: c(r["merchant_net_total"]),
  });
}

const READERS: { has: string[]; read: (r: Row) => RawLine }[] = [
  { has: ["Timestamp local date", "Net total", "Error charges", "Commission"], read: doordash },
  { has: ["Shop name", "Sales (excl. tax)", "Marketplace Fee", "Total payout"], read: uber },
  { has: ["merchant_net_total", "delivery_commission", "store_name"], read: grubhub },
];

/**
 * Every row of these files. Monthly exports overlap by a day, so a row that is exactly the same in two files counts once;
 * the same row twice within one file is two rows.
 */
export function readPayoutFiles(files: { name: string; text: string }[]): RawLine[] {
  const out: RawLine[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const cells = parseCsv(f.text.replace(/^\uFEFF/, "")).map((r) => r.map((v) => String(v ?? "").trim()));
    const at = cells.slice(0, 3).findIndex((h) => READERS.some((x) => x.has.every((k) => h.includes(k))));
    if (at < 0) throw new FileError(`${f.name} isn't a payout report KoreFi can read.`);
    const head = cells[at];
    const { read } = READERS.find((x) => x.has.every((k) => head.includes(k)))!;
    const mine: string[] = [];
    for (const r of cells.slice(at + 1)) {
      if (!r.some(Boolean)) continue;
      const key = r.join("\u0001");
      mine.push(key);
      if (seen.has(key)) continue;
      const l = read(Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
      if (!/^\d{4}-\d\d-\d\d$/.test(l.date) || !l.store) throw new FileError(`${f.name} has a row with no date or store.`);
      out.push(l);
    }
    for (const k of mine) seen.add(k);
  }
  return out;
}

/** Adds rows up by day, store and app, with each store under the name KoreFi shows. */
export function byDay(rows: RawLine[], nameOf: (store: string) => string): PayoutLine[] {
  const out = new Map<string, PayoutLine>();
  for (const r of rows) {
    const store = nameOf(r.store);
    const key = `${r.date}|${store}|${r.app}`;
    const l = out.get(key) ?? { date: r.date, store, app: r.app, ...noSums() };
    l.orders += r.orders;
    for (const k of MONEY) l[k] += r[k];
    out.set(key, l);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.store.localeCompare(b.store) || a.app.localeCompare(b.app));
}

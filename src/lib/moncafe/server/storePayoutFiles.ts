// Reads the delivery apps' own payout exports into a line per day, store and app (lib/moncafe/storePayouts). Plain code,
// no AI. Order numbers and customers are only used to add up, never kept. Server only.
//   DoorDash: Financial report, "detailed transactions"
//   Uber Eats: Payments report, "order details" (a line of explanations sits above the column names)
//   Grubhub: Transactions export
// and DoorDash's Marketing report ("promotion" and "sponsored listing") into a line per day, store and kind of offer.
import { FileError } from "./files";
import { parseCsv } from "./sheets";
import { DINE_IN, ONLINE, TAKE_OUT, type PosDay } from "../storePos";
import { MONEY, noOffer, noSums, OFFER_SUMS, plusDays, type OfferKind, type OfferLine, type PayoutApp, type PayoutLine, type PayoutSums } from "../storePayouts";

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
 * Every row of these files, each named by its report's columns. Monthly exports overlap by a day, so a row that is
 * exactly the same in two files counts once; the same row twice within one file is two rows.
 */
function rowsOf<T extends { has: string[] }>(files: { name: string; text: string }[], readers: T[], what: string): { file: string; reader: T; row: Row }[] {
  const out: { file: string; reader: T; row: Row }[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const cells = parseCsv(f.text.replace(/^\uFEFF/, "")).map((r) => r.map((v) => String(v ?? "").trim()));
    const at = cells.slice(0, 3).findIndex((h) => readers.some((x) => x.has.every((k) => h.includes(k))));
    if (at < 0) throw new FileError(`${f.name} isn't a ${what} KoreFi can read.`);
    const head = cells[at];
    const reader = readers.find((x) => x.has.every((k) => head.includes(k)))!;
    const mine: string[] = [];
    for (const r of cells.slice(at + 1)) {
      if (!r.some(Boolean)) continue;
      const key = r.join("\u0001");
      mine.push(key);
      if (!seen.has(key)) out.push({ file: f.name, reader, row: Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])) });
    }
    for (const k of mine) seen.add(k);
  }
  return out;
}
const checked = <L extends { date: string; store: string }>(l: L, file: string): L => {
  if (!/^\d{4}-\d\d-\d\d$/.test(l.date) || !l.store) throw new FileError(`${file} has a row with no date or store.`);
  return l;
};

export const readPayoutFiles = (files: { name: string; text: string }[]): RawLine[] => rowsOf(files, READERS, "payout report").map(({ file, reader, row }) => checked(reader.read(row), file));

// ───────── DoorDash's marketing report ─────────

const KIND: Record<string, OfferKind> = {
  "Smart campaign": "smart",
  "Order discount": "spend",
  "Discount for new customers": "newCustomer",
  "Buy N, get one": "bogo",
  "Offer free or discounted items": "item",
};
/** The loyalty program has no type of its own in the report, only its name. */
function offerKind(r: Row): OfferKind {
  const type = r["Type of promotion"];
  const kind = KIND[type] ?? (/^loyalty/i.test(r["Campaign name"]) ? "loyalty" : undefined);
  if (!kind) throw new FileError(`DoorDash's “${type === "NULL" ? r["Campaign name"] : type}” is a kind of offer KoreFi doesn't know yet.`);
  return kind;
}
const count = (v: string) => c(v) / 100;
const offer = (r: Row, kind: OfferKind): OfferLine => ({
  date: r["Date"],
  store: r["Store name"],
  kind,
  orders: count(r["Orders"]),
  sales: c(r["Sales"]),
  // Both are written as positive amounts here, unlike the financial report.
  cost: c(starts(r, "Customer discounts from marketing | (Funded by you")) + c(starts(r, "Marketing fees")),
  newCustomers: count(r["New customers acquired"]),
  customers: count(r["New customers acquired"]) + count(r["Existing customers acquired"]),
});
const OFFER_READERS: { has: string[]; read: (r: Row) => OfferLine }[] = [
  { has: ["Type of promotion", "Campaign name", "New customers acquired", "Existing customers acquired"], read: (r) => offer(r, offerKind(r)) },
  { has: ["Impressions", "Clicks", "Average CPA", "New customers acquired", "Existing customers acquired"], read: (r) => offer(r, "ads") },
];

/** DoorDash's marketing files, added up by day, store and kind of offer, with each store under the name KoreFi shows. */
export function readOfferFiles(files: { name: string; text: string }[], nameOf: (store: string) => string): OfferLine[] {
  const out = new Map<string, OfferLine>();
  for (const { file, reader, row } of rowsOf(files, OFFER_READERS, "DoorDash marketing report")) {
    const r = checked(reader.read(row), file);
    const store = nameOf(r.store);
    const key = `${r.date}|${store}|${r.kind}`;
    const l = out.get(key) ?? { date: r.date, store, kind: r.kind, ...noOffer() };
    for (const k of OFFER_SUMS) l[k] += r[k];
    out.set(key, l);
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.store.localeCompare(b.store) || a.kind.localeCompare(b.kind));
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

// ───────── POS orders ─────────

/** Toast's dining option → the channel, named as an owner would. */
function channelOf(option: string) {
  const o = option.split(" - ")[0];
  if (["DoorDash", "Uber Eats", "Grubhub"].includes(o)) return o;
  if (/^Dine In/.test(o)) return DINE_IN;
  return /^Take Out/.test(o) ? TAKE_OUT : ONLINE;
}

/** One store's Toast "OrderDetails" exports, added up by day and channel. Customers' names are in there and never kept. */
export function readPos(files: { name: string; text: string }[], from: string, to: string): PosDay[] {
  const seen = new Set<string>();
  const out = new Map<string, PosDay>();
  for (const f of files) {
    const [head, ...rows] = parseCsv(f.text.replace(/^\uFEFF/, "")).map((r) => r.map((v) => String(v ?? "").trim()));
    if (!["Order Id", "Opened", "Dining Options", "Amount", "Discount Amount", "Voided"].every((k) => head?.includes(k))) throw new FileError(`${f.name} isn't a Toast order details export.`);
    for (const cells of rows) {
      if (!cells.some(Boolean)) continue;
      const r: Row = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
      if (seen.has(r["Order Id"])) continue;
      seen.add(r["Order Id"]);
      if (r["Voided"] === "true") continue;
      const m = /^(\d+)\/(\d+)\/(\d+) (\d+):\d+ ([AP])M$/.exec(r["Opened"]);
      if (!m) throw new FileError(`“${r["Opened"]}” isn't a time KoreFi can read.`);
      const day = `20${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
      // Stores close after midnight, so an order before 4 AM is still the day before's.
      const date = (Number(m[4]) % 12) + (m[5] === "P" ? 12 : 0) < 4 ? plusDays(day, -1) : day;
      if (date < from || date > to) continue;
      const channel = channelOf(r["Dining Options"]);
      const d = out.get(`${date}|${channel}`) ?? { date, channel, orders: 0, sales: 0, discounts: 0 };
      d.orders += 1;
      d.sales += c(r["Amount"]);
      d.discounts += c(r["Discount Amount"]);
      out.set(`${date}|${channel}`, d);
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.channel.localeCompare(b.channel));
}

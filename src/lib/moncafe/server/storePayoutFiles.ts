// Reads the delivery apps' own payout exports into a line per day, store and app (lib/moncafe/storePayouts). Plain code,
// no AI. Order numbers and customers are only used to add up, never kept. Server only.
//   DoorDash: Financial report, "detailed transactions"
//   Uber Eats: Payments report, "order details" (a line of explanations sits above the column names)
//   Grubhub: Transactions export
// and DoorDash's Marketing report ("promotion" and "sponsored listing") into a line per day, store and kind of offer.
import { FileError } from "./files";
import { parseCsv } from "./sheets";
import { DINE_IN, ONLINE, TAKE_OUT, type PosDay } from "../storePos";
import { MONEY, PAYOUT_APPS, noOffer, noSums, OFFER_SUMS, plusDays, type Checks, type Extras, type OfferKind, type OfferLine, type PayoutApp, type PayoutLine, type PayoutSums } from "../storePayouts";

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
  // DoorDash corrects an order by taking it back (a negative row) and listing it again, so the one taken back is uncounted.
  return line("DoorDash", r["Timestamp local date"], r["Store name"], r["Transaction type"] === "Order" ? Math.sign(sales) : 0, {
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

/** What the payout reports say besides each day's sums (Extras). */
export function readExtras(files: { name: string; text: string }[], nameOf: (store: string) => string, from: string, to: string): Extras {
  const unpaid = new Map<string, Extras["unpaid"][number]>();
  const offers = new Map<string, Extras["uberOffers"][number]>();
  const rates = new Map<string, Extras["uberRates"][number]>();
  const mix = new Map<string, Extras["mix"][number]>();
  const oddFees: Extras["oddFees"] = [];
  const into = <T extends object>(m: Map<string, T>, key: string, start: T, add: (x: T) => void) => add(m.get(key) ?? (m.set(key, start), start));
  for (const { file, reader, row } of rowsOf(files, READERS, "payout report")) {
    const l = checked(reader.read(row), file);
    if (l.date < from || l.date > to) continue;
    const store = nameOf(l.store);
    if (l.app === "DoorDash" && ["", "NULL"].includes(row["Payout date"] ?? "") && "Payout date" in row) into(unpaid, `${l.date}|${store}`, { store, date: l.date, amount: 0 }, (x) => (x.amount += l.paid));
    if (l.app === "DoorDash" && row["Transaction type"] === "Fee" && row["Description"] !== "Tablet fee") oddFees.push({ app: l.app, store, date: l.date, name: row["Description"], amount: -l.paid });
    if (l.app === "DoorDash" && row["Transaction type"] === "Order" && l.sales) {
      // An offer has a fee of its own, up to $1. A bigger one, or any without an offer, is for an ad.
      const off = l.promos !== 0;
      const ad = Math.abs(l.ads) > (off ? 100 : 0);
      into(mix, `${l.date}|${store}`, { date: l.date, store, ad: 0, offer: 0, both: 0, none: 0 }, (x) => (x[ad ? (off ? "both" : "ad") : off ? "offer" : "none"] += Math.sign(l.sales)));
    }
    const other = row["Other payments description"];
    if (l.app === "Uber Eats" && other && !["Ad spend", "Restaurant refunds"].includes(other)) oddFees.push({ app: l.app, store, date: l.date, name: other, amount: -c(row["Other payments"]) });
    if (l.app !== "Uber Eats" || l.sales <= 0) continue;
    // Uber Eats pays part of its buy one, get one offers, and of no other kind.
    const funded = c(row["Marketing adjustment"]);
    const offer = funded > 0;
    into(offers, `${l.date}|${store}|${offer}`, { date: l.date, store, offer, orders: 0, sales: 0, paid: 0, cost: 0, funded: 0, fee: 0 }, (x) => {
      x.orders += 1;
      x.sales += l.sales;
      x.paid += l.paid;
      x.cost -= l.promos;
      x.funded += funded;
      x.fee -= c(row["Offer Redemption Fee"]);
    });
    const rate = Number(row["Marketplace fee %"]);
    if (!rate) continue;
    const pickup = !row["Dining mode"]?.startsWith("Delivery");
    const member = row["Customer Uber Membership Status"] === "Uber One member";
    into(rates, `${store}|${pickup}|${member}|${rate}`, { store, pickup, member, rate, base: 0 }, (x) => (x.base += Math.round((-l.commission * 100) / rate)));
  }
  return { unpaid: [...unpaid.values()].filter((x) => x.amount), uberOffers: [...offers.values()], uberRates: [...rates.values()], mix: [...mix.values()], oddFees };
}

// ───────── Checks ─────────

const table = (text: string): Row[] => {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, "")).map((r) => r.map((v) => String(v ?? "").trim()));
  return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
};
/**
 * DoorDash's payout summary and one store's Toast orders ("OrderDetails"). `payouts`: the
 * payout reports, to check them against. Order numbers are only used to match, and names are never read into the result.
 */
export function readChecks(files: { name: string; text: string }[], payouts: { name: string; text: string }[], posStore: string, nameOf: (store: string) => string, from: string, to: string): Checks {
  const out: Checks = {};
  const seen = new Set<string>();
  const pos: Row[] = [];
  const reports = rowsOf(payouts, READERS, "payout report");
  for (const f of files) {
    const rows = table(f.text);
    const has = (...k: string[]) => k.every((x) => x in (rows[0] ?? {}));
    if (has("Payout ID", "Payout status", "Net total")) {
      const orders = new Map<string, number>();
      for (const { row } of reports) if (row["Payout ID"]) orders.set(row["Payout ID"], (orders.get(row["Payout ID"]) ?? 0) + c(row["Net total"]));
      // A payout made in the first two weeks can hold orders from before the report starts.
      const paid = new Map<string, number>();
      const days: string[] = [];
      for (const r of rows) {
        if (r["Payout date"] < plusDays(from, 14) || r["Payout date"] === "NULL") continue;
        paid.set(r["Payout ID"], (paid.get(r["Payout ID"]) ?? 0) + c(r["Net total"]));
        days.push(r["Payout date"]);
      }
      days.sort();
      if (days.length) out.payouts = { from: days[0], to: days.at(-1)!, count: paid.size, matched: [...paid].filter(([id, n]) => orders.get(id) === n).length, paid: [...paid.values()].reduce((a, b) => a + b, 0) };
    } else if (has("Dining Options", "Opened", "Tab Names")) {
      for (const r of rows) if (!seen.has(r["Order Id"])) seen.add(r["Order Id"]), pos.push(r);
    } else throw new FileError(`${f.name} isn't a file KoreFi can check against.`);
  }
  if (!pos.length) return out;
  const days = new Map<string, NonNullable<Checks["channels"]>["days"][number]>();
  const tabs = new Set<string>();
  // The delivery orders rung up, to look for in the payout reports. Only their words are kept here, never in the result.
  const rung: { words: string[]; date: string; app: PayoutApp; amount: number }[] = [];
  for (const r of pos) {
    const channel = channelOf(r["Dining Options"]);
    const words = r["Tab Names"].toUpperCase().split(/[\s#]+/).filter(Boolean);
    for (const w of words) tabs.add(w);
    // A voided order did reach the POS, but it's no sale.
    if (r["Voided"] === "true") continue;
    const m = /^(\d+)\/(\d+)\/(\d+) (\d+):\d+ ([AP])M$/.exec(r["Opened"]);
    if (!m) throw new FileError(`“${r["Opened"]}” isn't a time KoreFi can read.`);
    const day = `20${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    // The store closes after midnight, so an order before 4 AM is still the day before's.
    const date = (Number(m[4]) % 12) + (m[5] === "P" ? 12 : 0) < 4 ? plusDays(day, -1) : day;
    if (date < from || date > to) continue;
    const x = days.get(`${date}|${channel}`) ?? { date, channel, orders: 0, sales: 0 };
    x.orders += 1;
    x.sales += c(r["Amount"]);
    days.set(`${date}|${channel}`, x);
    if ((PAYOUT_APPS as readonly string[]).includes(channel) && c(r["Amount"]) > 0) rung.push({ words, date, app: channel as PayoutApp, amount: c(r["Amount"]) });
  }
  out.channels = { store: posStore, days: [...days.values()] };
  const ids = new Set<string>();
  const known = new Set<string>();
  for (const { reader, row } of reports) {
    const l = reader.read(row);
    const any = (row["DoorDash order ID"] ?? row["Order ID"] ?? row["order_number"] ?? "").replace(/^#/, "").toUpperCase();
    if (any && nameOf(l.store) === posStore) known.add(any).add(`UBER${any}`);
    if (l.sales <= 0 || l.date < from || l.date > to || nameOf(l.store) !== posStore) continue;
    const id = row["DoorDash order ID"] ?? row["Order ID"] ?? row["order_number"];
    if (id) ids.add(id.replace(/^#/, "").toUpperCase());
  }
  if (ids.size) out.inPos = { store: posStore, orders: ids.size, found: [...ids].filter((id) => tabs.has(id) || tabs.has(`UBER${id}`)).length, missing: rung.filter((o) => !o.words.some((w) => known.has(w))).map(({ date, app, amount }) => ({ date, app, amount })) };
  return out;
}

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
  fees: c(starts(r, "Marketing fees")),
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

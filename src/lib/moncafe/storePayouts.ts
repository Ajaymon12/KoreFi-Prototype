// What the delivery apps paid each store, from their payout reports. Shared by the dashboard and the server
// (server/storePayouts). Money is in cents. Every line adds up: sales + the five deductions = paid.

export const PAYOUT_APPS = ["DoorDash", "Uber Eats", "Grubhub"] as const;
export type PayoutApp = (typeof PAYOUT_APPS)[number];

/** `sales`: menu prices before tax and discounts. The rest are negative when they cost the store. `promos`: discounts the
 *  store paid for, less what the app put in. `refunds`: error charges, less any won back. `other`: tablet fees, tips, tax. */
export const MONEY = ["sales", "commission", "promos", "ads", "refunds", "other", "paid"] as const;
export type MoneyKey = (typeof MONEY)[number];
export type PayoutSums = { orders: number } & Record<MoneyKey, number>;
/** One day, store and app. */
export type PayoutLine = { date: string; store: string; app: PayoutApp } & PayoutSums;
export type PayoutStore = { name: string; /** Null: the reports don't say. */ franchise: boolean | null };
export type StorePayouts = { lines: PayoutLine[]; stores: PayoutStore[]; /** Empty: no marketing report has been added. */ offers: OfferLine[]; /** Missing: the reports were added before KoreFi kept these. */ extras?: Extras; checks?: Checks; /** Food as a % of menu price, for what an offer brought back. */ foodPct?: number; from: string; to: string };
/** What the reports say besides each day's sums. Money in cents.
 *  `unpaid`: DoorDash orders with no payout date yet. `uberOffers`: Uber Eats orders with a buy one, get one free item
 *  (the offers Uber Eats helps pay for) and without; `cost` is the store's part with `fee`, `funded` is Uber Eats' part.
 *  `uberRates`: the commission % on Uber Eats orders, with the sales it was charged on.
 *  `mix`: DoorDash orders that came with an ad fee, an offer, both or neither. `oddFees`: charges outside the usual ones. */
export type Extras = {
  unpaid: { store: string; date: string; amount: number }[];
  uberOffers: { date: string; store: string; offer: boolean; orders: number; sales: number; paid: number; cost: number; funded: number; fee: number }[];
  uberRates: { store: string; pickup: boolean; member: boolean; rate: number; base: number }[];
  mix: { date: string; store: string; ad: number; offer: number; both: number; none: number }[];
  oddFees: { app: PayoutApp; store: string; date: string; name: string; amount: number }[];
};
/** From the files that come beside the payout reports. Each part is there only when its file is.
 *  `payouts`: DoorDash's payouts added up again from its orders.
 *  `channels`: one store's POS orders, by day. `inPos`: that store's delivery orders found in the POS. */
export type Checks = {
  payouts?: { from: string; to: string; count: number; matched: number; paid: number };
  channels?: { store: string; days: { date: string; channel: string; orders: number; sales: number }[] };
  inPos?: { store: string; orders: number; found: number; /** In the POS, but in no payout report. */ missing?: { date: string; app: PayoutApp; amount: number }[] };
};

/** A payout worth a closer look: less than this share of sales reached the store (an app cut over 40%). */
export const PAYOUT_LIMIT = 0.6;

// ───────── DoorDash offers ─────────

/** What DoorDash calls each kind of offer → what KoreFi calls it. Sponsored listings are paid placement, not an offer. */
export const OFFER_KINDS = {
  loyalty: "Loyalty rewards",
  smart: "Smart campaign",
  spend: "Spend X, get Y off",
  newCustomer: "New customer discount",
  bogo: "Buy one, get one",
  item: "Free or discounted item",
  ads: "Sponsored listings",
} as const;
export type OfferKind = keyof typeof OFFER_KINDS;
/** Money in cents. `cost`: what the store paid, discounts and marketing fees together (positive); `fees` is the fees alone. `customers`: the new
 *  and returning ones. DoorDash leaves some without either label, and those aren't counted. */
export type OfferSums = { orders: number; sales: number; cost: number; newCustomers: number; customers: number; fees: number };
export const OFFER_SUMS = ["orders", "sales", "cost", "newCustomers", "customers", "fees"] as const;
/** One day, store and kind of offer. */
export type OfferLine = { date: string; store: string; kind: OfferKind } & OfferSums;
export const noOffer = (): OfferSums => ({ orders: 0, sales: 0, cost: 0, newCustomers: 0, customers: 0, fees: 0 });
export function addOffers(lines: OfferSums[]): OfferSums {
  const t = noOffer();
  for (const l of lines) for (const k of OFFER_SUMS) t[k] += l[k];
  return t;
}

export const noSums = (): PayoutSums => ({ orders: 0, sales: 0, commission: 0, promos: 0, ads: 0, refunds: 0, other: 0, paid: 0 });
export function addUp(lines: PayoutSums[]): PayoutSums {
  const t = noSums();
  for (const l of lines) {
    t.orders += l.orders;
    for (const k of MONEY) t[k] += l[k];
  }
  return t;
}
/** A share of sales; null when there were none. */
export const share = (part: number, s: PayoutSums) => (s.sales > 0 ? part / s.sales : null);
/** The share of sales that reached the store, after commission, promos, ads, refunds and other fees. */
export const payoutShare = (s: PayoutSums) => share(s.paid, s);
/** Below the limit as shown, so 60.0% is never marked. */
export const underLimit = (p: number | null) => p !== null && Math.round(p * 1000) < PAYOUT_LIMIT * 1000;

// ───────── Periods ─────────

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
export const plusDays = (iso: string, n: number) => new Date(at(iso) + n * DAY).toISOString().slice(0, 10);
export const daysIn = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY) + 1;
export type Period = { id: string; label: string; from: string; to: string };

/** The choices for the data there is: the last 1 and 4 weeks, each month, and all of it. */
export function periodsFor(from: string, to: string): Period[] {
  const out: Period[] = [];
  const last = (id: string, label: string, days: number) => daysIn(from, to) > days && out.push({ id, label, from: plusDays(to, 1 - days), to });
  last("4w", "Last 4 weeks", 28);
  last("1w", "Last 7 days", 7);
  for (let m = to.slice(0, 7); m >= from.slice(0, 7); m = plusDays(`${m}-01`, -1).slice(0, 7)) {
    const end = plusDays(plusDays(`${m}-01`, 31).slice(0, 8) + "01", -1);
    const p = { from: `${m}-01` < from ? from : `${m}-01`, to: end > to ? to : end };
    const name = new Date(at(`${m}-01`)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
    out.push({ id: m, label: p.from === `${m}-01` && p.to === end ? name : `${name} (${dayRange(p.from, p.to)})`, ...p });
  }
  out.push({ id: "all", label: "All reports", from, to });
  return out;
}

/** The same number of days just before, or null when the reports don't go back that far. */
export function before(p: Period, from: string): { from: string; to: string } | null {
  const start = plusDays(p.from, -daysIn(p.from, p.to));
  return start < from ? null : { from: start, to: plusDays(p.from, -1) };
}

const short = (iso: string) => new Date(at(iso)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Nov 30 – Dec 27" · "Dec 1–27" */
export const dayRange = (a: string, b: string) => (a === b ? short(a) : a.slice(0, 7) === b.slice(0, 7) ? `${short(a)}–${Number(b.slice(8))}` : `${short(a)} – ${short(b)}`);

/** Whole weeks (Monday to Sunday), oldest first. Part weeks at either end are left out, so weeks can be compared. */
export function weeksIn(from: string, to: string): { from: string; to: string }[] {
  const weekday = (new Date(at(from)).getUTCDay() + 6) % 7;
  const out = [];
  for (let m = plusDays(from, (7 - weekday) % 7); plusDays(m, 6) <= to; m = plusDays(m, 7)) out.push({ from: m, to: plusDays(m, 6) });
  return out;
}

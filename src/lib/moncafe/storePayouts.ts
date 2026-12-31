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
export type StorePayouts = { lines: PayoutLine[]; stores: PayoutStore[]; from: string; to: string };

/** The app cut worth a closer look, as a share of sales. */
export const CUT_LIMIT = 0.4;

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
/** Everything that didn't reach the store: commission, promos, ads, refunds and other fees. */
export const appCut = (s: PayoutSums) => share(s.sales - s.paid, s);
/** Above the limit as shown, so 40.0% is never marked. */
export const overLimit = (cut: number | null) => cut !== null && Math.round(cut * 1000) > CUT_LIMIT * 1000;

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

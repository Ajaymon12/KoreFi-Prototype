// The Payout reconciliation agent: last week's delivery orders as the apps report them, against the same orders in the
// POS, matched by order ID. The two sides are Mon' Cafe's generated orders (server/orders) standing in for the apps'
// payout reports and a Toast export, with a few real-life problems planted in them (standIns). matchOrders knows nothing
// of what was planted: it finds the problems from the two lists, so real reports can replace the stand-ins as they are.
// Orders stay out of the run's saved output (thousands of rows): steps pass totals, and the matching reads them again.
// Server only.

import * as XLSX from "xlsx";
import { DAY, DEFAULT_TZ, isoDay, lastWeekMonday, weekLabel, zoned } from "../time";
import { noise, usd, weekCharges } from "./data";
import { APPS, cents, deliveryOrders } from "./orders";
import { demoDataOnly } from "./org";
import { MONCAFE_STORES } from "../outlets";

type App = (typeof APPS)[number];
/** An order on an app's payout report. Amounts in cents. `sales`: menu prices before promotions; `paid`: what the app paid for it, before ads and error charges. */
export type AppOrder = { id: string; app: App; outlet: string; date: string; minute: number; sales: number; promo: number; commission: number; paid: number; cancelled?: { reason: string; afterSeconds: number } };
/** The same order in the POS. A voided order counts as no sale. */
export type PosOrder = { id: string; app: App; outlet: string; date: string; minute: number; sales: number; status: "completed" | "voided" };
type Hours = { outlet: string; app: App; appCloses: number; storeCloses: number };
export type Week = { monday: number; apps: AppOrder[]; pos: PosOrder[]; ads: Record<App, number>; errorCharges: Record<App, number>; charges: { app: App; outlet: string; date: string; amount: number }[]; hours: Hours[] };

const dollars = (c: number) => c / 100;
/** "$18.50": one order's amount, with cents. */
const exact = (c: number) => `$${dollars(c).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n: number) => n.toLocaleString("en-US");
const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, "0")}` : ""} ${m < 720 ? "AM" : "PM"}`;
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
const short = (outlet: string) => (outlet === "Damen & Chicago" ? "Damen" : outlet);

// ───────── The stand-in reports ─────────

/** Last week's two sides. Stand-ins until the apps' payout reports and the POS are connected. */
export const weekOrders = (now = new Date()): Week => weekOf(lastWeekMonday(now), now);

/** Any week's two sides, by its Monday. Always the same for the same week, so the last few are remembered. */
const weeksKept = new Map<string, Week>();
export function weekOf(monday: number, now = new Date()): Week {
  demoDataOnly("payout reports");
  const back = Math.round((lastWeekMonday(now) - monday) / (7 * DAY));
  const key = `${monday}|${back}`;
  const kept = weeksKept.get(key);
  if (kept) return kept;
  const week = makeWeek(monday, back);
  weeksKept.set(key, week);
  if (weeksKept.size > 40) weeksKept.delete(weeksKept.keys().next().value!);
  return week;
}

function makeWeek(monday: number, back: number): Week {
  const day = (n: number) => isoDay(monday + n * DAY);
  const apps: AppOrder[] = deliveryOrders(Array.from({ length: 7 }, (_, i) => day(i))).map((o) => ({ id: o.id, app: o.app as App, outlet: o.outlet, date: o.date, minute: o.minute, sales: o.itemsC, promo: o.promo, commission: o.commission, paid: o.net - o.commission }));
  const pos: PosOrder[] = apps.map((o) => ({ id: o.id, app: o.app, outlet: o.outlet, date: o.date, minute: o.minute, sales: o.sales, status: "completed" }));
  const id = (k: string) => `#${Math.floor(noise(`${day(0)}|${k}|a`) * 65536).toString(16).toUpperCase().padStart(4, "0")}${Math.floor(noise(`${day(0)}|${k}|b`) * 65536).toString(16).toUpperCase().padStart(4, "0")}`;
  const dd = (k: string, outlet: string, d: number, minute: number) => ({ id: id(k), app: "DoorDash" as const, outlet, date: day(d), minute });

  // Pickup orders the customer cancelled after the kitchen made them: the app still pays, the POS voids the sale.
  [1250, 1425, 1575, 1850].forEach((sales, k) => {
    const o = dd(`paid${k}`, "Hyde Park", [1, 2, 4, 5][k], [510, 745, 800, 760][k]);
    const commission = Math.round(sales * 0.25);
    apps.push({ ...o, sales, promo: 0, commission, paid: sales - commission, cancelled: { reason: "Customer cancelled", afterSeconds: 900 } });
    pos.push({ ...o, sales, status: "voided" });
  });
  // Cancelled within seconds and unpaid, but the POS kept it, so the kitchen made it.
  const ghost = dd("ghost", "Damen & Chicago", 3, 752);
  apps.push({ ...ghost, sales: 1850, promo: 0, commission: 0, paid: 0, cancelled: { reason: "Cancelled", afterSeconds: 4 } });
  pos.push({ ...ghost, sales: 1850, status: "completed" });
  // Ordered after the store closed, because the app's hours run later than the store's.
  apps.push({ ...dd("closed", "Oak Park", 6, 19 * 60 + 10), sales: 3240, promo: 0, commission: 0, paid: 0, cancelled: { reason: "Store closed", afterSeconds: 600 } });
  // Gurnee's tablet drops offline on Saturday afternoon: nine orders in a row never reach the POS.
  const lost = new Set(apps.filter((o) => o.outlet === "Gurnee" && o.date === day(5) && o.minute >= 15 * 60).sort(byTime).slice(0, 9).map((o) => o.id));

  // Error charges are the Chargeback agent's, so both agents name the same figure.
  const charges = weekCharges(back, monday);
  const each = (f: (a: App) => number) => Object.fromEntries(APPS.map((a) => [a, f(a)])) as Record<App, number>;
  return {
    monday,
    apps: apps.sort(byTime),
    pos: pos.filter((o) => !lost.has(o.id)).sort(byTime),
    ads: each((a) => Math.round(sum(apps.filter((o) => o.app === a), (o) => o.sales) * { DoorDash: 0.018, "Uber Eats": 0.014, Grubhub: 0 }[a])),
    errorCharges: each((a) => sum(charges.filter((c) => c.app === a), (c) => cents(c.amount))),
    charges: charges.map((c) => ({ app: c.app as App, outlet: c.outlet, date: c.date, amount: cents(c.amount) })),
    hours: [{ outlet: "Oak Park", app: "DoorDash", appCloses: 20 * 60, storeCloses: 19 * 60 }],
  };
}

function byTime(a: { date: string; minute: number; id: string }, b: { date: string; minute: number; id: string }) {
  return a.date.localeCompare(b.date) || a.minute - b.minute || a.id.localeCompare(b.id);
}

// ───────── Matching ─────────

export type ProblemKind = "ghost" | "closed" | "offline" | "missing" | "unpaid" | "amount" | "pos_only";
type Row = { id: string; app: App; outlet: string; date: string; minute: number; value: number; appSales: number; posSales: number; paid: number };
export type Problem = { kind: ProblemKind; outlet: string; title: string; detail: string; orders: Row[] };
/** This many orders in a row at one outlet missing from the POS is one problem (the tablet), not many. */
const OFFLINE_RUN = 4;

/** Pairs the two lists by app and order ID. `fine`: orders that differ for a good reason, so they aren't raised. */
export function matchOrders({ apps, pos, hours }: Pick<Week, "apps" | "pos" | "hours">) {
  const key = (o: { app: string; id: string }) => `${o.app}|${o.id}`;
  const inPos = new Map(pos.map((o) => [key(o), o]));
  const inApps = new Set(apps.map(key));
  const row = (a: AppOrder | undefined, p: PosOrder | undefined): Row => {
    const o = (a ?? p)!;
    return { id: o.id, app: o.app, outlet: o.outlet, date: o.date, minute: o.minute, value: o.sales, appSales: a && (a.paid > 0 || !a.cancelled) ? a.sales : 0, posSales: p?.status === "completed" ? p.sales : 0, paid: a?.paid ?? 0 };
  };
  const problems: Problem[] = [];
  const fine: Row[] = [];
  const missing: AppOrder[] = [];
  let matched = 0;
  const raise = (kind: ProblemKind, r: Row, title: string, detail: string) => problems.push({ kind, outlet: r.outlet, title, detail, orders: [r] });

  for (const a of apps) {
    const p = inPos.get(key(a));
    const r = row(a, p);
    const when = `${weekday(a.date)} ${clock(a.minute)}`;
    if (a.cancelled) {
      if (a.paid > 0) {
        if (p?.status === "completed") matched++;
        else fine.push(r);
      } else if (p?.status === "completed") raise("ghost", r, "cancelled by the app, but your kitchen made it", `${a.app} cancelled it ${a.cancelled.afterSeconds < 60 ? `in ${a.cancelled.afterSeconds} seconds` : "before it was picked up"} and paid nothing. Your POS kept it (${exact(p.sales)}, ${when}).`);
      else if (/closed/i.test(a.cancelled.reason)) {
        const h = hours.find((x) => x.outlet === a.outlet && x.app === a.app);
        raise("closed", r, "cancelled as “store closed”", `Ordered ${when} (${exact(a.sales)}), not paid.${h && a.minute >= h.storeCloses && a.minute < h.appCloses ? ` ${a.app} shows you open until ${clock(h.appCloses)}, but the store closes at ${clock(h.storeCloses)}.` : ""}`);
      } else matched++; // Cancelled on both sides.
    } else if (!p) missing.push(a);
    else if (p.status === "voided") raise("amount", r, "voided in your POS, but delivered", `${a.app} delivered it and has ${exact(a.sales)} (${when}).`);
    else if (a.paid <= 0) raise("unpaid", r, "delivered but not paid", `${a.app} paid nothing for an order of ${exact(a.sales)} (${when}).`);
    else if (a.sales !== p.sales) raise("amount", r, "different amounts", `${a.app} has ${exact(a.sales)}, your POS has ${exact(p.sales)} (${when}).`);
    else matched++;
  }
  for (const p of pos) if (!inApps.has(key(p)) && p.status === "completed") raise("pos_only", row(undefined, p), "in your POS, not on the app's report", `${exact(p.sales)}, ${weekday(p.date)} ${clock(p.minute)}.`);

  // Missing orders: a run of them with nothing getting through in between is the store's tablet, told once.
  const lost = new Set(missing.map(key));
  const places = [...new Set(missing.map((o) => `${o.outlet}|${o.date}`))];
  for (const place of places) {
    const all = apps.filter((o) => `${o.outlet}|${o.date}` === place && !(o.cancelled && o.paid <= 0)).sort(byTime);
    let run: AppOrder[] = [];
    const close = () => {
      if (run.length >= OFFLINE_RUN) {
        const [first, last] = [run[0], run[run.length - 1]];
        problems.push({ kind: "offline", outlet: first.outlet, title: `tablet offline ${weekday(first.date)} ${clock(first.minute)} to ${clock(last.minute)}`, detail: `${run.length} of the day's ${all.length} delivery orders never reached your POS, one after another. The apps paid for them, so only your POS sales are short, by ${exact(sum(run, (o) => o.sales))}.`, orders: run.map((o) => row(o, undefined)) });
      } else run.forEach((o) => raise("missing", row(o, undefined), "not in your POS", `${o.app} has it at ${exact(o.sales)}, ${weekday(o.date)} ${clock(o.minute)}.`));
      run = [];
    };
    for (const o of all) {
      if (lost.has(key(o))) run.push(o);
      else close();
    }
    close();
  }
  return { checked: new Set([...inApps, ...inPos.keys()]).size, matched, fine, problems };
}

// ───────── The steps ─────────

const money = (w: Week, app?: App) => {
  const os = w.apps.filter((o) => (!app || o.app === app) && (o.paid > 0 || !o.cancelled));
  const of = (r: Record<App, number>) => (app ? r[app] : sum(APPS.slice(), (a) => r[a]));
  const m = { sales: sum(os, (o) => o.sales), commission: sum(os, (o) => o.commission), promotions: sum(os, (o) => o.promo), ads: of(w.ads), errorCharges: of(w.errorCharges) };
  return { orders: os.length, ...m, paid: m.sales - m.commission - m.promotions - m.ads - m.errorCharges };
};
const inDollars = (m: ReturnType<typeof money>) => ({ orders: m.orders, sales: dollars(m.sales), commission: dollars(m.commission), promotions: dollars(m.promotions), ads: dollars(m.ads), errorCharges: dollars(m.errorCharges), paid: dollars(m.paid), keptPct: Math.round((m.paid / m.sales) * 100) });

/** Get App Payouts: last week's payout reports, added up per app. */
export function appPayouts(now = new Date()) {
  const w = weekOrders(now);
  return { week: isoDay(w.monday), label: weekLabel(w.monday), orders: w.apps.length, byApp: APPS.map((a) => ({ app: a, ...inDollars(money(w, a)) })) };
}

/** Get POS Orders: the same week's delivery orders as the POS recorded them. */
export function posOrders(now = new Date()) {
  const w = weekOrders(now);
  const of = (a?: App) => w.pos.filter((o) => (!a || o.app === a) && o.status === "completed");
  return { week: isoDay(w.monday), label: weekLabel(w.monday), orders: w.pos.length, voided: w.pos.filter((o) => o.status === "voided").length, byApp: APPS.map((a) => ({ app: a, orders: of(a).length, sales: dollars(sum(of(a), (o) => o.sales)) })) };
}

/** Why an app and the POS show different sales at an outlet, in words, where they do. */
function differences(w: Week, r: ReturnType<typeof matchOrders>) {
  const out: { outlet: string; app: App; appSales: number; posSales: number; posIsLowerBy: number; why: string[] }[] = [];
  for (const outlet of new Set(w.apps.map((o) => o.outlet)))
    for (const app of APPS) {
      const here = (x: { outlet: string; app: string }) => x.outlet === outlet && x.app === app;
      const a = sum(w.apps.filter((o) => here(o) && (o.paid > 0 || !o.cancelled)), (o) => o.sales);
      const p = sum(w.pos.filter((o) => here(o) && o.status === "completed"), (o) => o.sales);
      if (a === p) continue;
      const fine = r.fine.filter(here);
      const why = r.problems.flatMap((x) => {
        const os = x.orders.filter(here);
        const gap = sum(os, (o) => o.appSales - o.posSales);
        return gap ? [`${exact(Math.abs(gap))}: ${os.length} ${os.length === 1 ? "order" : "orders"}, ${x.title}.`] : [];
      });
      if (fine.length) why.unshift(`${exact(sum(fine, (o) => o.appSales))}: ${fine.length} pickup ${fine.length === 1 ? "order" : "orders"} customers cancelled after the kitchen made them. ${app} still paid for them; the POS marks them as voided. Nothing to fix.`);
      out.push({ outlet, app, appSales: dollars(a), posSales: dollars(p), posIsLowerBy: dollars(a - p), why });
    }
  return out;
}

const BULLET: Record<ProblemKind, (p: Problem) => string> = {
  ghost: (p) => `app cancelled it, your kitchen made it (${exact(p.orders[0].posSales)})`,
  closed: (p) => `${p.title} (${exact(p.orders[0].value)})`,
  offline: (p) => `${p.title} (${p.orders.length} orders)`,
  missing: (p) => p.title,
  unpaid: (p) => `${p.title} (${exact(p.orders[0].appSales)})`,
  amount: (p) => p.title,
  pos_only: (p) => p.title,
};
const ORDER: ProblemKind[] = ["unpaid", "ghost", "closed", "offline", "amount", "missing", "pos_only"];

/** Match Orders: everything the message, the chat and the order list say. Only last week is kept. */
export function payoutCheck(now = new Date(), week?: string) {
  demoDataOnly("payout reports");
  const w = weekOrders(now);
  if (week && week !== isoDay(w.monday)) throw new Error("Those orders are from an earlier week. Run the agent from the start.");
  const r = matchOrders(w);
  const m = money(w);
  const problems = [...r.problems].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const toCheck = sum(problems, (p) => p.orders.length);
  const good = r.checked - toCheck;
  const kept = Math.round((m.paid / m.sales) * 100);
  // Whole dollars that add up: the commission takes the rounding.
  const whole = (c: number) => Math.round(c / 100);
  const commission = whole(m.sales) - whole(m.promotions) - whole(m.ads) - whole(m.errorCharges) - whole(m.paid);
  const things = `${problems.length} ${problems.length === 1 ? "thing" : "things"} to look at`;
  const shown = problems.slice(0, 5).map((p) => `• ${short(p.outlet)}: ${BULLET[p.kind](p)}`);
  if (problems.length > shown.length) shown.push(`• and ${problems.length - shown.length} more`);
  const fmt = {
    week: weekLabel(w.monday),
    checked: count(r.checked),
    good: count(good),
    match: problems.length ? `✅ ${count(good)} of ${count(r.checked)} delivery orders check out` : `✅ All ${count(r.checked)} delivery orders check out. Nothing to look at.`,
    sales: usd(dollars(m.sales)),
    commission: usd(commission),
    promotions: usd(dollars(m.promotions)),
    ads: usd(dollars(m.ads)),
    errorCharges: usd(dollars(m.errorCharges)),
    paid: usd(dollars(m.paid)),
    kept: `${kept}¢ of every dollar`,
    problems: problems.length ? `\n\n👀 ${things}\n${shown.join("\n")}` : "",
    things: problems.length ? things : "Nothing to look at",
    fine: r.fine.length ? `${r.fine.length} orders were cancelled after the kitchen made them. The app still paid, so there's nothing to do.` : "",
    file: `${toCheck} ${toCheck === 1 ? "order" : "orders"} to check.xlsx`,
  };
  return {
    week: isoDay(w.monday),
    label: weekLabel(w.monday),
    orders: { checked: r.checked, checkOut: good, toCheck, cancelledButPaid: r.fine.length },
    totals: { ...inDollars(m), notPaidOut: dollars(m.sales - m.paid) },
    bank: "Not checked. KoreFi isn't connected to the bank, so it can't say whether a payout arrived there: say exactly that if asked.",
    byApp: APPS.map((a) => ({ app: a, ...inDollars(money(w, a)) })),
    problems: problems.map((p) => ({ kind: p.kind, outlet: p.outlet, title: p.title, detail: p.detail, orders: p.orders.length, orderIds: p.orders.map((o) => o.id) })),
    differences: differences(w, r),
    fmt,
    note: "Compared with each app's payout report and the POS (Toast), not with the bank. Error charges are last week's chargebacks, before what KoreFi won back.",
  };
}

/** The orders to check, as an Excel file. */
export function ordersToCheck(now = new Date()): { name: string; bytes: Uint8Array } | null {
  demoDataOnly("payout reports");
  const w = weekOrders(now);
  const { problems } = matchOrders(w);
  if (!problems.length) return null;
  const rows = problems.flatMap((p) => p.orders.map((o) => ({ "Order ID": o.id, App: o.app, Outlet: o.outlet, Date: o.date, Time: clock(o.minute), "What happened": p.title[0].toUpperCase() + p.title.slice(1), "Order value": dollars(o.value), "App sales": dollars(o.appSales), "POS sales": dollars(o.posSales), "App paid": dollars(o.paid), Details: p.detail })));
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet["!cols"] = [12, 11, 18, 11, 9, 44, 11, 10, 10, 10, 100].map((wch) => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Orders to check");
  return { name: payoutCheck(now).fmt.file, bytes: new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" })) };
}

/** One order to check, for the dashboard's grid. Dollars. Null: that side has no figure (not in the POS or voided there, or
 *  not on the app's report). An app that reported the order and paid nothing is a real 0. */
export type OrderRow = { id: string; app: App; outlet: string; date: string; time: string; kind: ProblemKind; title: string; detail: string; value: number | null; posSales: number | null; paid: number | null };

/** The orders to check in the week starting `week` (a Monday), so the grid always matches the run on the dashboard. */
export function orderRows(week: string): OrderRow[] {
  demoDataOnly("payout reports");
  // Any day in the week after makes `week` "last week".
  return toRows(matchOrders(weekOrders(new Date(Date.parse(`${week}T12:00:00Z`) + 10 * DAY))).problems);
}

function toRows(problems: Problem[]): OrderRow[] {
  return problems
    .flatMap((p) => p.orders.map((o) => ({ p, o })))
    .sort((a, b) => byTime(b.o, a.o))
    .map(({ p, o }) => ({
      id: o.id,
      app: o.app,
      outlet: o.outlet,
      date: o.date,
      time: clock(o.minute),
      kind: p.kind,
      title: p.title[0].toUpperCase() + p.title.slice(1),
      detail: p.detail,
      value: p.kind === "pos_only" ? null : dollars(o.value),
      posSales: o.posSales ? dollars(o.posSales) : null,
      paid: p.kind === "pos_only" ? null : dollars(o.paid),
    }));
}

// ───────── The dashboard: any weeks, apps and outlets ─────────

/** How far back the week calendar goes, and the most weeks shown together. */
export const WEEKS_BACK = 26;
export const MOST_WEEKS = 12;
type Source = App | "POS";
/** Which days of a week a report covers. KoreFi's team uploads the reports by hand; until uploads are recorded, sample
 *  weeks follow the days the reports really come: DoorDash on Tuesday, Uber Eats on Thursday, Grubhub and the POS daily. */
export type Upload = { source: Source; days: string[]; /** The day of its last upload. */ uploaded: string | null };
/** Sample weeks with something missing, to look at those states: the last week shown has it. */
export const GAPS = ["doordash", "grubhub-days", "apps", "pos"] as const;
export type Gap = (typeof GAPS)[number];

export function uploadsOf(monday: number, now = new Date(), gap?: Gap): Upload[] {
  const z = zoned(now, DEFAULT_TZ);
  const today = Date.UTC(z.year, z.month - 1, z.day);
  const week = Array.from({ length: 7 }, (_, i) => monday + i * DAY);
  const weekly = (source: Source, after: number, hour: number): Upload => {
    const due = monday + after * DAY;
    const here = today > due || (today === due && z.hour >= hour);
    return { source, days: here ? week.map(isoDay) : [], uploaded: here ? isoDay(due) : null };
  };
  const daily = (source: Source): Upload => {
    const days = week.filter((d) => d < today);
    return { source, days: days.map(isoDay), uploaded: days.length ? isoDay(days[days.length - 1] + DAY) : null };
  };
  const none = (u: Upload): Upload => ({ ...u, days: [], uploaded: null });
  return [weekly("DoorDash", 8, 8), weekly("Uber Eats", 10, 6), daily("Grubhub"), daily("POS")].map((u) => {
    if (gap === "pos" && u.source === "POS") return none(u);
    if ((gap === "apps" && u.source !== "POS") || (gap === "doordash" && u.source === "DoorDash")) return none(u);
    if (gap === "grubhub-days" && u.source === "Grubhub") return { ...u, days: u.days.filter((d) => d !== isoDay(week[3]) && d !== isoDay(week[4])) };
    return u;
  });
}

type Money = { orders: number; sales: number; commission: number; promotions: number; ads: number; errorCharges: number; paid: number };
const NO_MONEY: Money = { orders: 0, sales: 0, commission: 0, promotions: 0, ads: 0, errorCharges: 0, paid: 0 };
const plus = (a: Money, b: Money) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v + b[k as keyof Money]])) as Money;
/** Cents. One app's week at these outlets, on the days its report covers. */
function appMoney(w: Week, app: App, days: string[], at: (outlet: string) => boolean): Money {
  const all = w.apps.filter((o) => o.app === app);
  const mine = all.filter((o) => days.includes(o.date) && at(o.outlet));
  const os = mine.filter((o) => o.paid > 0 || !o.cancelled);
  // The app bills ads for the whole account: an outlet's part follows its sales.
  const ads = Math.round((w.ads[app] * sum(mine, (o) => o.sales)) / (sum(all, (o) => o.sales) || 1));
  const m = { orders: os.length, sales: sum(os, (o) => o.sales), commission: sum(os, (o) => o.commission), promotions: sum(os, (o) => o.promo), ads, errorCharges: sum(w.charges.filter((c) => c.app === app && days.includes(c.date) && at(c.outlet)), (c) => c.amount) };
  return { ...m, paid: m.sales - m.commission - m.promotions - m.ads - m.errorCharges };
}
const asDollars = (m: Money): Money => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, k === "orders" ? v : dollars(v)])) as Money;

export type PayoutAsk = { from: string; to: string; apps?: string[]; outlets?: string[]; gap?: Gap };

/** The Payout check dashboard for the weeks from `from` to `to` (Mondays). Empty `apps` or `outlets` means all. Dollars. */
export function payoutWeeks(ask: PayoutAsk, now = new Date()) {
  demoDataOnly("payout reports");
  const [first, last] = [ask.from, ask.to].map((d) => Date.parse(`${d}T00:00:00Z`));
  const count = Math.round((last - first) / (7 * DAY)) + 1;
  const mondays = Array.from({ length: count }, (_, i) => first + i * 7 * DAY);
  const apps = APPS.filter((a) => !ask.apps?.length || ask.apps.includes(a));
  const at = (outlet: string) => !ask.outlets?.length || ask.outlets.includes(outlet);
  const thisWeek = lastWeekMonday(now) + 7 * DAY;
  const uploads = mondays.map((m) => uploadsOf(m, now, m === last ? ask.gap : undefined));
  const daysOf = (i: number, s: Source) => uploads[i].find((u) => u.source === s)!.days;

  const by = apps.map((app) => ({ app, money: NO_MONEY, before: 0, days: 0, checked: 0, toCheck: 0, toCheckValue: 0, waiting: 0 }));
  const stores = MONCAFE_STORES.map((o) => o.name).filter(at).map((outlet) => ({ outlet, money: NO_MONEY, before: 0 }));
  const problems: Problem[] = [];
  mondays.forEach((monday, i) => {
    const w = weekOf(monday, now);
    const pos = daysOf(i, "POS");
    const covered = (app: App, date: string) => daysOf(i, app).includes(date);
    const mine = (o: { app: App; outlet: string }) => apps.includes(o.app) && at(o.outlet);
    // An order is checked once both sides have its day.
    const ready = (o: { app: App; outlet: string; date: string }) => mine(o) && covered(o.app, o.date) && pos.includes(o.date);
    const [a, p] = [w.apps.filter(ready), w.pos.filter(ready)];
    for (const s of stores)
      for (const app of apps) {
        const [days, was] = [daysOf(i, app), monday - count * 7 * DAY];
        s.money = plus(s.money, appMoney(w, app, days, (o) => o === s.outlet));
        s.before += appMoney(weekOf(was, now), app, uploadsOf(was, now).find((u) => u.source === app)!.days, (o) => o === s.outlet).paid;
      }
    const found = matchOrders({ apps: a, pos: p, hours: w.hours }).problems;
    problems.push(...found);
    for (const row of by) {
      const days = daysOf(i, row.app);
      row.days += days.length;
      row.money = plus(row.money, appMoney(w, row.app, days, at));
      if (days.length === 7) row.before += appMoney(weekOf(monday - count * 7 * DAY, now), row.app, uploadsOf(monday - count * 7 * DAY, now).find((u) => u.source === row.app)!.days, at).paid;
      row.checked += new Set([...a, ...p].filter((o) => o.app === row.app).map((o) => o.id)).size;
      const mineToCheck = found.flatMap((x) => x.orders).filter((o) => o.app === row.app);
      row.toCheck += mineToCheck.length;
      row.toCheckValue += sum(mineToCheck, (o) => o.value);
      // In on one side only: the orders the other side is still needed for.
      const one = (o: { app: App; outlet: string; date: string }) => o.app === row.app && mine(o) && covered(o.app, o.date) !== pos.includes(o.date);
      row.waiting += new Set([...w.apps.filter((o) => one(o) && covered(o.app, o.date)), ...w.pos.filter((o) => one(o) && pos.includes(o.date))].map((o) => o.id)).size;
    }
  });

  const whole = count * 7;
  /** Weeks still going aren't compared: a few days against a full week says nothing. */
  const compare = last < thisWeek;
  const keptOf = (m: Money) => (m.sales ? ((m.sales - m.paid) / m.sales) * 100 : 0);
  const byApp = by.map((r) => ({
    app: r.app,
    /** Null: none of its reports are uploaded. */
    money: r.days ? { ...asDollars(r.money), keptPct: keptOf(r.money) } : null,
    change: compare && r.days === whole ? dollars(r.money.paid - r.before) : null,
    checked: r.checked,
    toCheck: r.toCheck,
    toCheckValue: dollars(r.toCheckValue),
    waiting: r.waiting,
  }));
  const total = by.reduce((t, r) => plus(t, r.money), NO_MONEY);
  const compared = byApp.filter((r) => r.change !== null);

  // The twelve weeks up to the last one picked, for the line. Weeks without every report are left out.
  const trend = Array.from({ length: 12 }, (_, i) => last - (11 - i) * 7 * DAY).flatMap((m) => {
    const ups = uploadsOf(m, now, m === last ? ask.gap : undefined);
    const w = weekOf(m, now);
    if (!apps.every((a) => ups.find((u) => u.source === a)!.days.length === 7)) return [];
    const c = apps.reduce((t, a) => plus(t, appMoney(w, a, ups.find((u) => u.source === a)!.days, at)), NO_MONEY);
    return [{ week: weekLabel(m), monday: isoDay(m), paid: dollars(c.paid), sales: dollars(c.sales), orders: c.orders, keptPct: keptOf(c) }];
  });

  return {
    from: ask.from,
    to: ask.to,
    weeks: count,
    going: last >= thisWeek,
    label: count === 1 ? weekLabel(first) : spanLabel(first, last + 6 * DAY),
    byApp,
    /** The same money store by store, most paid first. `change`: against the weeks before, only when every report is in. */
    byStore: stores
      .map((s) => ({ outlet: s.outlet, ...asDollars(s.money), keptPct: keptOf(s.money), change: compare && by.every((x) => x.days === whole) ? dollars(s.money.paid - s.before) : null }))
      .sort((a, b) => b.paid - a.paid),
    totals: byApp.some((r) => r.money) ? { ...asDollars(total), keptPct: keptOf(total) } : null,
    change: compared.length ? { amount: compared.reduce((s, r) => s + r.change!, 0), apps: compared.length } : null,
    trend,
    /** Reports that don't cover all of their week, and when each came. */
    uploads: mondays.flatMap((m, i) => uploads[i].filter((u) => u.source === "POS" || apps.includes(u.source)).map((u) => ({ ...u, week: isoDay(m), label: weekLabel(m), missing: Array.from({ length: 7 }, (_, d) => isoDay(m + d * DAY)).filter((d) => !u.days.includes(d)) }))),
    orders: toRows(problems),
  };
}
export type PayoutWeeks = ReturnType<typeof payoutWeeks>;

function spanLabel(from: number, to: number) {
  const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${day(from)}–${day(to)}`;
}

// Mon' Cafe's report data for the KoreFi steps. Like the rest of the prototype it's generated, not read from Toast or
// the delivery apps: the same day always gives the same numbers, so runs are repeatable. It lives in the present
// (lib/moncafe/time): "last week" is last Monday–Sunday and "last month" the previous calendar month.
// Outlets are the account's ten (lib/moncafe/outlets).

import { MONCAFE_STORES } from "../outlets";
import { demoDataOnly, restaurantName } from "./org";
import { appLabel, STATUS_LABEL, type AppKey, type CbStatus } from "@/lib/finance/chargebacks";
import { SAMPLE_CHARGES, SAMPLE_WEEKLY, sampleDayIndex, type SampleApp, type SampleStatus } from "@/lib/mvp3/sampleWeek";
import { DAY, isoDay, lastMonth, lastWeekMonday, weekLabel } from "../time";

export const MONCAFE_OUTLETS = MONCAFE_STORES.map((o) => o.name);
const CHANNELS = [
  { name: "In store", fee: 0.025, share: 0.46 },
  { name: "Website", fee: 0.035, share: 0.09 },
  { name: "DoorDash", fee: 0.25, share: 0.22 },
  { name: "Uber Eats", fee: 0.27, share: 0.15 },
  { name: "Grubhub", fee: 0.22, share: 0.08 },
] as const;

/** Deterministic 0…1 from a string. */
export function noise(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

const round = (n: number) => Math.round(n * 100) / 100;
/** "$1,813": whole dollars, for messages. */
export const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** One outlet's day, per channel. scripts/moncafe-sheets.ts splits these into items and orders. */
export function dayFor(date: string, outlet: string) {
  demoDataOnly("sales");
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  const weekend = dow === 0 || dow === 6 ? 1.25 : 1;
  const base = 2600 + 900 * noise(outlet);
  return CHANNELS.map((c) => {
    const gross = round(base * c.share * weekend * (0.85 + 0.3 * noise(`${date}|${outlet}|${c.name}`)));
    const orders = Math.max(1, Math.round(gross / (c.name === "In store" ? 14 : 27)));
    const errorCharges = c.fee > 0.2 ? round(gross * 0.012 * noise(`${date}|${outlet}|${c.name}|err`)) : 0;
    const fees = round(gross * c.fee);
    return { channel: c.name, orders, gross, fees, errorCharges, net: round(gross - fees - errorCharges) };
  });
}

// ───────── Periods ─────────

export type Period = "today" | "yesterday" | "last_7_days" | "last_week" | "last_month" | "since_last_month" | "last_4_weeks" | "last_13_weeks";
export const PERIOD_LABEL: Record<Period, string> = {
  today: "Today so far",
  yesterday: "Yesterday",
  last_7_days: "Last 7 days",
  last_week: "Last week (Mon–Sun)",
  last_month: "Last month",
  since_last_month: "Since the 1st of last month",
  last_4_weeks: "Last 4 weeks",
  last_13_weeks: "Last 13 weeks",
};

/** [first, last] ISO days of a period, and how to name it ("Nov 23–29", "November 2026"). */
export function range(period: Period, now = new Date()): { from: string; to: string; name: string } {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const mon = lastWeekMonday(now);
  switch (period) {
    case "today":
      return { from: isoDay(today), to: isoDay(today), name: "Today" };
    case "yesterday":
      return { from: isoDay(today - DAY), to: isoDay(today - DAY), name: `Yesterday, ${fmtDay(isoDay(today - DAY))}` };
    case "last_7_days":
      return { from: isoDay(today - 7 * DAY), to: isoDay(today - DAY), name: "Last 7 days" };
    case "last_week":
      return { from: isoDay(mon), to: isoDay(mon + 6 * DAY), name: `Last week, ${weekLabel(mon)}` };
    case "last_month": {
      const m = lastMonth(now);
      return { ...m, name: m.name };
    }
    case "since_last_month": {
      const m = lastMonth(now);
      return { from: m.from, to: isoDay(today - DAY), name: `${fmtDay(m.from)} to ${fmtDay(isoDay(today - DAY))}` };
    }
    case "last_4_weeks":
      return { from: isoDay(mon - 3 * 7 * DAY), to: isoDay(mon + 6 * DAY), name: `Last 4 weeks, ${weekLabel(mon - 21 * DAY).split("–")[0]} – ${weekLabel(mon).split("–")[1]}` };
    case "last_13_weeks":
      return { from: isoDay(mon - 12 * 7 * DAY), to: isoDay(mon + 6 * DAY), name: `Last 13 weeks, ${weekLabel(mon - 84 * DAY).split("–")[0]} – ${weekLabel(mon).split("–")[1]}` };
  }
}

const daysIn = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) out.push(isoDay(t));
  return out;
};

/** Older step settings said `weeks: 1 | 13`; they still work. */
export const periodOf = (input: Record<string, unknown>, fallback: Period): Period => {
  if (typeof input.period === "string" && input.period in PERIOD_LABEL) return input.period as Period;
  const w = Number(input.weeks);
  return w >= 13 ? "last_13_weeks" : w >= 4 ? "last_4_weeks" : w >= 1 ? "last_week" : fallback;
};

// ───────── Sales ─────────

export function salesReport(period: Period, now = new Date()) {
  demoDataOnly("sales");
  const r = range(period, now);
  const days = daysIn(r.from, r.to);
  const outlets = MONCAFE_OUTLETS.map((outlet) => {
    const rows = days.flatMap((d) => dayFor(d, outlet));
    const byChannel = CHANNELS.map((c) => {
      const x = rows.filter((y) => y.channel === c.name);
      return { channel: c.name, orders: x.reduce((s, y) => s + y.orders, 0), gross: round(x.reduce((s, y) => s + y.gross, 0)), fees: round(x.reduce((s, y) => s + y.fees, 0)), errorCharges: round(x.reduce((s, y) => s + y.errorCharges, 0)), net: round(x.reduce((s, y) => s + y.net, 0)) };
    });
    const sum = (k: "gross" | "net" | "fees" | "errorCharges" | "orders") => round(byChannel.reduce((s, x) => s + x[k], 0));
    return { outlet, gross: sum("gross"), net: sum("net"), fees: sum("fees"), errorCharges: sum("errorCharges"), orders: sum("orders"), byChannel };
  });
  const total = (k: "gross" | "net" | "fees" | "errorCharges" | "orders") => round(outlets.reduce((s, x) => s + x[k], 0));
  // Day by day for anything longer than a day, so "yesterday" or "last Tuesday" can be answered from a longer period.
  const byDay =
    days.length > 1
      ? days.map((d) => {
          const all = MONCAFE_OUTLETS.flatMap((o) => dayFor(d, o));
          return { date: d, day: fmtDay(d), orders: all.reduce((s, x) => s + x.orders, 0), gross: round(all.reduce((s, x) => s + x.gross, 0)), net: round(all.reduce((s, x) => s + x.net, 0)) };
        })
      : undefined;
  return {
    restaurant: restaurantName(),
    period: PERIOD_LABEL[period],
    label: r.name,
    from: r.from,
    to: r.to,
    currency: "USD",
    totals: { gross: total("gross"), net: total("net"), fees: total("fees"), errorCharges: total("errorCharges"), orders: total("orders") },
    outlets,
    ...(byDay ? { byDay } : {}),
    note: "Prototype data, generated per day so it repeats.",
  };
}

// ───────── Chargebacks ─────────
// The Chargebacks dashboard's sample week (lib/mvp3/sampleWeek), so a Telegram message names the same figures as the
// dashboard: last week is that week exactly ($397, 33 orders, $216 won back, Damen on top). The 15 weeks before it
// repeat its orders scaled to the dashboard's weekly trend (SAMPLE_WEEKLY), all settled, for the longer periods.

const SAMPLE_TOTAL = SAMPLE_CHARGES.reduce((n, x) => n + x[5], 0);
const SAMPLE_APP: Record<SampleApp, AppKey> = { dd: "doordash", ue: "uber", gh: "grubhub" };
const SAMPLE_STATUS: Record<SampleStatus, CbStatus> = { Won: "won", "Awaiting decision": "disputing", "Still to dispute": "new", Denied: "lost" };

/** `back` weeks before last week (0 = last week), Monday-start in ms. Sun–Sat sample days land on Mon–Sun. */
const short = (s: string) => s.replace(/^.*? – /, "");

function sampleWeekRows(back: number, monday: number) {
  const weekly = SAMPLE_WEEKLY[(((SAMPLE_WEEKLY.length - 1 - back) % SAMPLE_WEEKLY.length) + SAMPLE_WEEKLY.length) % SAMPLE_WEEKLY.length];
  const scale = back === 0 ? 1 : weekly / SAMPLE_TOTAL;
  return SAMPLE_CHARGES.map(([outlet, day, app, item, reason, amount, status], i) => {
    const date = isoDay(monday + ((sampleDayIndex(day) + 6) % 7) * DAY);
    const st: CbStatus = back === 0 ? SAMPLE_STATUS[status] : status === "Denied" ? "lost" : "won";
    const amt = round(amount * scale);
    return { id: `${app.toUpperCase()}-${back}-${i}`, store: outlet, app: SAMPLE_APP[app], item, reason, amount: amt, wonBack: st === "won" ? amt : 0, status: st, date, weekStart: monday };
  });
}

/** One week's error charges, a row each: the same rows chargebackReport adds up. `back`: weeks before last week. */
export function weekCharges(back: number, monday: number) {
  demoDataOnly("chargebacks");
  // Charges name some outlets by one street ("Damen" for "Damen & Chicago").
  const outletOf = (store: string) => MONCAFE_OUTLETS.find((o) => o === store) ?? MONCAFE_OUTLETS.find((o) => o.split(" & ").includes(store)) ?? store;
  return sampleWeekRows(back, monday).map((c) => ({ app: appLabel(c.app), outlet: outletOf(short(c.store)), date: c.date, amount: c.amount }));
}

export function chargebackReport(period: Period, now = new Date()) {
  demoDataOnly("chargebacks");
  const r = range(period === "today" || period === "yesterday" || period === "last_7_days" ? "last_week" : period, now);
  // 16 weeks cover any period here; then keep the rows whose date falls in it.
  const last = lastWeekMonday(now);
  const all = Array.from({ length: 16 }, (_, back) => sampleWeekRows(back, last - back * 7 * DAY)).flat();
  const rows = all.filter((c) => c.date >= r.from && c.date <= r.to);
  const sum = (xs: typeof rows, f: (c: (typeof rows)[number]) => number) => round(xs.reduce((s, c) => s + f(c), 0));
  const group = (key: (c: (typeof rows)[number]) => string) =>
    [...rows.reduce((m, c) => m.set(key(c), [...(m.get(key(c)) ?? []), c]), new Map<string, typeof rows>())]
      .map(([name, cs]) => ({ name, count: cs.length, charged: sum(cs, (c) => c.amount), wonBack: sum(cs, (c) => c.wonBack) }))
      .sort((a, b) => b.charged - a.charged);
  const weeks = [...new Set(rows.map((c) => c.weekStart))].sort((a, b) => a - b);
  const byWeek = weeks.map((w) => {
    const cs = rows.filter((c) => c.weekStart === w);
    return { week: weekLabel(w), count: cs.length, charged: sum(cs, (c) => c.amount), wonBack: sum(cs, (c) => c.wonBack) };
  });
  const lastClosed = isoDay(lastWeekMonday(now) + 6 * DAY);
  const charged = sum(rows, (c) => c.amount);
  const outlets = group((c) => short(c.store));
  const items = group((c) => c.item);
  const reasons = group((c) => c.reason);
  const apps = group((c) => appLabel(c.app));
  // Ready-to-print values for messages ({{step_1['fmt']['charged']}} gives "$128"), so a template never shows 127.94.
  const fmt = {
    name: r.name.replace(/^Last week, /, ""),
    count: String(rows.length),
    charged: usd(charged),
    wonBack: usd(sum(rows, (c) => c.wonBack)),
    beingDisputed: usd(sum(rows.filter((c) => c.status === "disputing"), (c) => c.amount)),
    keptByApps: usd(sum(rows.filter((c) => c.status === "lost"), (c) => c.amount)),
    weeklyAverage: weeks.length ? `${usd(charged / weeks.length)} a week, ${Math.round(rows.length / weeks.length)} orders` : "none",
    topOutlet: outlets[0] ? `${outlets[0].name} (${usd(outlets[0].charged)})` : "none",
    topItem: items[0] ? `${items[0].name} (${items[0].count}×)` : "none",
    topReason: reasons[0] ? reasons[0].name : "none",
    topApp: apps[0] ? `${apps[0].name} (${usd(apps[0].charged)})` : "none",
  };
  return {
    restaurant: restaurantName(),
    period: PERIOD_LABEL[period] ?? period,
    label: r.name,
    from: r.from,
    to: r.to > lastClosed ? lastClosed : r.to,
    totals: {
      count: rows.length,
      charged: sum(rows, (c) => c.amount),
      wonBack: sum(rows, (c) => c.wonBack),
      beingDisputed: sum(rows.filter((c) => c.status === "disputing"), (c) => c.amount),
      keptByApps: sum(rows.filter((c) => c.status === "lost"), (c) => c.amount),
      weeklyAverage: weeks.length ? { count: round(rows.length / weeks.length), charged: round(sum(rows, (c) => c.amount) / weeks.length) } : null,
    },
    fmt,
    byWeek,
    byOutlet: outlets,
    byApp: apps,
    byItem: items.slice(0, 5),
    byReason: reasons.slice(0, 5),
    latest: [...rows].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((c) => ({ id: c.id, date: c.date, outlet: short(c.store), app: appLabel(c.app), item: c.item, amount: c.amount, status: STATUS_LABEL[c.status], reason: c.reason })),
    note: `KoreFi disputes every chargeback; the owner only sees where each one is. Reports are in up to ${lastClosed} (the last full week).`,
  };
}

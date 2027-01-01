// Mon' Cafe's two labor agents: Labor leakage and Labor forecast (KoreFi steps get_timesheets, find_leakage and
// forecast_labor). Server only.
//
// Clock-ins are made up like the rest of its POS data (data.ts): the shifts are the real ones (the "Past shifts" Google
// Sheet and the schedules the agent built, server/weeks), and each person's clock-in and clock-out are generated from
// them, the same every time. A few people habitually come in early or stay late, a few long shifts skip the meal break,
// and a cover can push someone over 40 hours.
//
// What the owner calls asked for (FigJam "Owner call findings"): don't overspend on labor (Manish), no overtime (Pete),
// labor first (Ron). Nobody asked for a forecast; Ron asked whether one could be accurate enough to save money, so the
// forecast shows how far off it was over the last 4 weeks.

import { parseHours, parseTime, ROLES, ROLE_IDS, timeText, type Knowledge, type RoleId } from "../knowledge";
import { DAY, isoDay, lastWeekMonday, weekLabel } from "../time";
import { getCosts, type Costs } from "./costs";
import { dayFor, noise, usd } from "./data";
import { getKnowledge } from "./knowledge";
import { localDay } from "./phrases";
import { dayText, demandFor, hoursOf, type Shift } from "./schedule";
import { demoDataOnly } from "./org";
import { SheetError, toIsoDay } from "./sheets";
import { scheduleView, type SeenShift } from "./weeks";

// ───────── Clock-ins ─────────

/** One shift as the POS clocked it. Times are minutes from midnight. */
/** `stayedFor`: the shift's person also worked the next or previous shift of someone who was out and wasn't covered. */
export type Punch = { date: string; outlet: string; name: string; role: RoleId; from: number; to: number; clockIn: number; clockOut: number; breakMin: number; breakSkipped: boolean; paidHours: number; pay: number; stayedFor?: string };

/** Minutes either side of a shift that aren't counted as early or late. */
const GRACE = 7;
const r1 = (n: number) => Math.round(n * 10) / 10;
const sumOf = <T>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);

function punch(s: Shift & { person: string }, k: Knowledge, stay?: { name: string; from: number; to: number }): Punch {
  const p = s.person;
  // Staying on for an uncovered shift: one long shift from the earlier start to the later end.
  if (stay) s = { ...s, start: Math.min(s.start, stay.from), end: Math.max(s.end, stay.to) };
  const early = noise(`${p}|habit|early`) < 0.12;
  const late = noise(`${p}|habit|late`) < 0.14;
  const nIn = noise(`${s.date}|${p}|in`);
  const nOut = noise(`${s.date}|${p}|out`);
  const clockIn = s.start + Math.round(early ? -(12 + 14 * nIn) : -6 + 9 * nIn);
  const clockOut = s.end + Math.round(late ? 20 + 35 * nOut : -2 + 9 * nOut);
  const long = hoursOf(s) >= k.limits.breakAfter;
  const breakSkipped = long && noise(`${s.date}|${p}|break`) < 0.08;
  const breakMin = long && !breakSkipped ? k.limits.breakMinutes : 0;
  return { date: s.date, outlet: s.outlet, name: p, role: s.role, from: s.start, to: s.end, clockIn, clockOut, breakMin, breakSkipped, paidHours: r1((clockOut - clockIn - breakMin) / 60), pay: k.pay[s.role], ...(stay ? { stayedFor: stay.name } : {}) };
}

/** The full weeks that have shifts, newest first, up to `n`. */
async function weeksWithShifts(n: number, now: Date) {
  const lastMonday = lastWeekMonday(now);
  const { weeks } = await scheduleView(null, now);
  const done = weeks.filter((w) => Date.parse(`${w.start}T00:00:00Z`) <= lastMonday).slice(0, n);
  const views = await Promise.all(done.map((w) => scheduleView(w.start, now)));
  return views.flatMap((v) => (v.week ? [v.week] : []));
}

export type Timesheets = { period: string; label: string; weeks: { start: string; label: string }[]; people: number; shifts: number; rows: Punch[] };

/** This week's shifts that have already ended, when the Schedule agent built this week, and everyone's hours on it. */
async function thisWeekSoFar(now: Date): Promise<{ ended: Shift[]; hours: Map<string, number> }> {
  const monday = isoDay(lastWeekMonday(now) + 7 * DAY);
  const v = await scheduleView(monday, now);
  if (v.week?.weekStart !== monday) return { ended: [], hours: new Map() };
  const today = localDay(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const hours = new Map<string, number>();
  for (const s of v.week.shifts) if (s.person && s.status !== "out") hours.set(s.person, (hours.get(s.person) ?? 0) + hoursOf(s));
  return { ended: v.week.shifts.filter((s) => s.date < today || (s.date === today && s.end <= minute)), hours };
}

/**
 * What a real POS shows that a schedule doesn't, planted the same every time: each week one person works a shift that
 * isn't theirs (a swap the manager didn't record), and one picks up an extra shift that isn't on the schedule at all.
 */
/** `favour`: this week's scheduled hours. Its extra shift goes to whoever has the most, as extra shifts usually do. */
function offSchedule(worked: (Shift & { person: string })[], favour?: { week: string; hours: Map<string, number> }): (Shift & { person: string })[] {
  const out = [...worked];
  for (const week of [...new Set(worked.map((s) => isoDay(mondayMs(s.date))))]) {
    const mine = worked.filter((s) => isoDay(mondayMs(s.date)) === week);
    const busy = (person: string, date: string) => out.some((s) => s.person === person && s.date === date);
    const pick = <T>(xs: T[], seed: string) => [...xs].sort((a, b) => noise(`${seed}|${JSON.stringify(a)}`) - noise(`${seed}|${JSON.stringify(b)}`))[0];
    // A swap: a barista off that day works another barista's shift at the same outlet.
    const swaps = mine.flatMap((s) => {
      if (s.role !== "barista") return [];
      const free = [...new Set(mine.filter((x) => x.outlet === s.outlet && x.role === s.role && x.person !== s.person).map((x) => x.person))].filter((p) => !busy(p, s.date));
      return free.length ? [{ s, by: pick(free, `${week}|${s.date}|swapby`) }] : [];
    });
    const swap = pick(swaps, `${week}|swap`);
    if (swap) out[out.indexOf(swap.s)] = { ...swap.s, person: swap.by };
    // An extra shift: someone repeats one of their shifts on a day they're off.
    // Never after the week's last shift, so this week's so-far clock-ins don't get one in the future.
    const last = mine.reduce((m, s) => (s.date > m ? s.date : m), "");
    const extras = mine.flatMap((s) => {
      const days = [0, 1, 2, 3, 4, 5, 6].map((i) => isoDay(mondayMs(s.date) + i * DAY)).filter((d) => d <= last && !busy(s.person, d));
      return days.length ? [{ s, date: pick(days, `${week}|${s.person}|extraday`) }] : [];
    });
    const hours = favour?.week === week ? favour.hours : null;
    const most = hours ? extras.filter((x) => hours.has(x.s.person)).sort((a, b) => hours.get(b.s.person)! - hours.get(a.s.person)! || noise(`${week}|${a.s.person}`) - noise(`${week}|${b.s.person}`))[0] : undefined;
    const extra = most ?? pick(extras, `${week}|extra`);
    if (extra) out.push({ ...extra.s, date: extra.date });
  }
  return out;
}

/** Clock-ins for the last `weeks` full weeks that have shifts, and with `current`, this week's shifts so far. */
export async function getTimesheets(weeks: number, now = new Date(), opts: { current?: boolean } = {}): Promise<Timesheets> {
  // Made up from the schedule, to stand in for a POS.
  demoDataOnly("clock-ins");
  const [k, found, soFar] = await Promise.all([getKnowledge(), weeksWithShifts(weeks, now), opts.current ? thisWeekSoFar(now) : Promise.resolve(null)]);
  if (!found.length) throw new Error("No shifts yet. Connect the Past shifts sheet, or let the Schedule agent build a week.");
  const shifts = [...found.flatMap((w) => w.shifts), ...(soFar?.ended ?? [])];
  const worked = offSchedule(
    shifts.filter((s): s is Shift & { person: string } => !!s.person && s.status !== "out"),
    soFar ? { week: isoDay(lastWeekMonday(now) + 7 * DAY), hours: soFar.hours } : undefined,
  );
  // Nobody covered it: someone with the same role on the shift before or after it stays on (how overtime happens).
  // The manager asks whoever is already there, any role, and the one with the most hours that week (who knows the job).
  const weekHours = new Map<string, number>();
  const wk = (s: Shift) => `${isoDay(mondayMs(s.date))}|${s.person}`;
  for (const s of worked) weekHours.set(wk(s), (weekHours.get(wk(s)) ?? 0) + hoursOf(s));
  const stays = new Map<Shift, { name: string; from: number; to: number }>();
  for (const out of shifts.filter((s) => s.status === "out" && !(s as { covered?: boolean }).covered)) {
    const next = worked
      .filter((s) => !stays.has(s) && s.date === out.date && s.outlet === out.outlet && (s.end === out.start || s.start === out.end))
      .sort((a, b) => (weekHours.get(wk(b)) ?? 0) - (weekHours.get(wk(a)) ?? 0))[0];
    if (!next) continue;
    stays.set(next, { name: out.person ?? "someone", from: out.start, to: out.end });
    weekHours.set(wk(next), (weekHours.get(wk(next)) ?? 0) + hoursOf(out));
  }
  const rows = worked
    .map((s) => punch(s, k, stays.get(s)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.outlet.localeCompare(b.outlet) || a.from - b.from);
  const list = found.map((w) => ({ start: w.weekStart, label: w.weekLabel })).reverse();
  return { period: weeks === 1 ? "Last week" : `Last ${weeks} weeks`, label: list.length === 1 ? list[0].label : `${list[0].label.split("–")[0]} – ${new Date(mondayMs(list.at(-1)!.start) + 6 * DAY).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`, weeks: list, people: new Set(rows.map((x) => x.name)).size, shifts: rows.length, rows };
}

// ───────── Clock-ins from a sheet ─────────
// In the product clock-ins come from the POS (Square, Toast). Until that's connected, a Google Sheet with the same
// columns stands in for it: scripts/moncafe-timesheets.ts writes one.

const TIMESHEET_COLUMNS = ["Date", "Outlet", "Name", "Clock in", "Clock out"];
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A sheet row's cell by column name, whatever its case or spacing ("Clock in", "clock_in", "Clock-In"). */
export function cells(rows: Record<string, unknown>[], required: string[]) {
  const head = new Map(Object.keys(rows[0] ?? {}).map((h) => [keyOf(h), h]));
  const gone = required.filter((c) => !head.has(keyOf(c)));
  if (rows.length && gone.length) throw new SheetError(`The sheet has no ${gone.map((c) => `"${c}"`).join(", ")} column${gone.length === 1 ? "" : "s"}. Its columns are: ${Object.keys(rows[0]).join(", ")}.`);
  return (r: Record<string, unknown>, col: string) => String(r[head.get(keyOf(col)) ?? ""] ?? "").trim();
}

const roleOf = (text: string): RoleId | null => ROLE_IDS.find((id) => keyOf(id) === keyOf(text) || keyOf(ROLES[id]) === keyOf(text)) ?? null;
const numOf = (text: string) => {
  const n = Number(text.replace(/[$,\s]/g, ""));
  return text && Number.isFinite(n) ? n : null;
};

/** Rows of a Timesheets sheet as clock-ins. Rows without a date, name or clock times are skipped. */
export function punchesFromSheet(rows: Record<string, unknown>[], k: Knowledge): Punch[] {
  const cell = cells(rows, TIMESHEET_COLUMNS);
  return rows.flatMap((r) => {
    const date = toIsoDay(cell(r, "Date"));
    const name = cell(r, "Name");
    const clockIn = parseTime(cell(r, "Clock in"));
    const clockOut = parseTime(cell(r, "Clock out"));
    if (!date || !name || clockIn == null || clockOut == null) return [];
    const role = roleOf(cell(r, "Role")) ?? "barista";
    const from = parseTime(cell(r, "Shift from")) ?? clockIn;
    const to = parseTime(cell(r, "Shift to")) ?? clockOut;
    const breakMin = numOf(cell(r, "Meal break (min)")) ?? 0;
    const breakSkipped = breakMin === 0 && (to - from) / 60 >= k.limits.breakAfter;
    const stayedFor = cell(r, "Stayed on for");
    return [{ date, outlet: cell(r, "Outlet"), name, role, from, to, clockIn, clockOut, breakMin, breakSkipped, paidHours: numOf(cell(r, "Paid hours")) ?? r1((clockOut - clockIn - breakMin) / 60), pay: numOf(cell(r, "Pay per hour")) ?? k.pay[role], ...(stayedFor ? { stayedFor } : {}) }];
  });
}

/** Clock-ins as Get Clock-ins gives them, or a Timesheets sheet's rows. */
export function asPunches(rows: unknown, k: Knowledge): Punch[] {
  const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  return list.length && typeof list[0].clockIn === "number" ? (list as unknown as Punch[]) : punchesFromSheet(list, k);
}

/** The last `n` full weeks in the clock-ins: a sheet can hold more, or this week so far. */
function fullWeeks(rows: Punch[], n: number, now: Date): Punch[] {
  const last = isoDay(lastWeekMonday(now));
  const weeks = [...new Set(rows.map((r) => isoDay(mondayMs(r.date))))].filter((w) => w <= last).sort().slice(-n);
  return rows.filter((r) => weeks.includes(isoDay(mondayMs(r.date))));
}

/** The planned shifts of each week in the clock-ins, where there's a schedule for it (agent-built or Past shifts). */
async function plannedFor(rows: Punch[], now: Date): Promise<Map<string, SeenShift[]>> {
  const weeks = [...new Set(rows.map((r) => isoDay(mondayMs(r.date))))];
  const views = await Promise.all(weeks.map((w) => scheduleView(w, now)));
  return new Map(views.flatMap((v, i) => (v.week?.weekStart === weeks[i] ? [[weeks[i], v.week.shifts] as const] : [])));
}

// ───────── Leakage ─────────

/** `unplanned`, `swap` and `noshow` compare the clock-ins with the schedule; only `unplanned` costs anything. */
export type LeakKind = "overtime" | "clock" | "overstaffed" | "break" | "unplanned" | "swap" | "noshow";
export type LeakItem = { kind: LeakKind; outlet: string; who?: string; when: string; text: string; cost: number };

const mondayMs = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
};
const daySales = (date: string, outlet: string) => sumOf(dayFor(date, outlet), (c) => c.gross);
const targetPct = (c: Costs, sales: number) => (c.staff.mode === "pct" ? c.staff.value : sales ? ((c.staff.value * 12) / 52 / sales) * 100 : 0);
const targetText = (c: Costs) => (c.staff.mode === "pct" ? `${c.staff.value}% of sales` : `${usd(c.staff.value)} a month per store`);

/** What the hours cost beyond the schedule and the sales: overtime, clock-ins outside the shift, overstaffed days. */
export function findLeakage(rows: Punch[], k: Knowledge, costs: Costs, planned: Map<string, SeenShift[]> = new Map()) {
  if (!rows.length) throw new Error("No clock-ins to check. Connect Read Clock-ins' output, e.g. {{step_1['rows']}}.");
  const weeks = [...new Set(rows.map((r) => isoDay(mondayMs(r.date))))].sort();
  const latest = weeks.at(-1)!;
  const items: LeakItem[] = [];

  // Overtime: over the week's limit, paid at time and a half. The extra half is the leak.
  const ot = new Map<string, { name: string; outlet: string; week: string; hours: number; pay: number; stayed: string[] }>();
  for (const r of rows) {
    const key = `${isoDay(mondayMs(r.date))}|${r.name}`;
    const x = ot.get(key) ?? { name: r.name, outlet: r.outlet, week: isoDay(mondayMs(r.date)), hours: 0, pay: r.pay, stayed: [] as string[] };
    x.hours += r.paidHours;
    if (r.stayedFor) x.stayed.push(r.stayedFor);
    ot.set(key, x);
  }
  for (const x of ot.values())
    if (x.hours > k.limits.maxHours + 0.05) {
      const over = r1(x.hours - k.limits.maxHours);
      items.push({ kind: "overtime", outlet: x.outlet, who: x.name, when: x.week, text: `${x.name} worked ${r1(x.hours)} hours in the week of ${weekLabel(mondayMs(x.week))}: ${over} hours of overtime${x.stayed.length ? `, after staying on for ${[...new Set(x.stayed)].join(" and ")}, who was out and not covered` : ""}`, cost: Math.round(over * x.pay * 0.5) });
    }

  // Clock-ins and clock-outs outside the shift, per person and week.
  const clock = new Map<string, { name: string; outlet: string; week: string; minutes: number; times: number; pay: number }>();
  for (const r of rows) {
    const extra = Math.max(0, r.from - r.clockIn - GRACE) + Math.max(0, r.clockOut - r.to - GRACE);
    if (!extra) continue;
    const key = `${isoDay(mondayMs(r.date))}|${r.name}`;
    const x = clock.get(key) ?? { name: r.name, outlet: r.outlet, week: isoDay(mondayMs(r.date)), minutes: 0, times: 0, pay: r.pay };
    x.minutes += extra;
    x.times++;
    clock.set(key, x);
  }
  for (const x of clock.values())
    if (x.minutes >= 30) items.push({ kind: "clock", outlet: x.outlet, who: x.name, when: x.week, text: `${x.name} was clocked in ${Math.round(x.minutes)} minutes outside their shifts, on ${x.times} shift${x.times === 1 ? "" : "s"}`, cost: Math.round((x.minutes / 60) * x.pay) });

  // Schedule vs what happened, for the weeks that have a schedule. A clock-in matches the person's own shift that day;
  // else a shift of the same outlet, role and start whose person didn't come (a swap); else it wasn't on the schedule.
  const vs = new Map<string, { planned: number; worked: number; unplannedHours: number }>();
  const unplannedOn = new Map<string, number>();
  for (const [week, shifts] of planned) {
    const expected = shifts.filter((s): s is SeenShift & { person: string } => !!s.person && s.status !== "out");
    const mine = rows.filter((r) => isoDay(mondayMs(r.date)) === week);
    const came = new Set(mine.map((r) => `${r.date}|${r.name}`));
    const used = new Set<SeenShift>();
    const rest: Punch[] = [];
    for (const r of mine) {
      const own = expected.find((s) => !used.has(s) && s.date === r.date && s.person === r.name);
      if (own) used.add(own);
      else rest.push(r);
    }
    let unplannedHours = 0;
    for (const r of rest) {
      const slot = expected.find((s) => !used.has(s) && s.date === r.date && s.outlet === r.outlet && s.role === r.role && s.start === r.from && !came.has(`${s.date}|${s.person}`));
      if (slot) {
        used.add(slot);
        items.push({ kind: "swap", outlet: r.outlet, who: r.name, when: r.date, text: `${r.name} worked ${slot.person}'s shift, ${dayText(r.date)} ${timeText(slot.start)}–${timeText(slot.end)} at ${r.outlet}`, cost: 0 });
      } else if (!r.stayedFor) {
        unplannedHours += r.paidHours;
        unplannedOn.set(`${r.date}|${r.outlet}`, (unplannedOn.get(`${r.date}|${r.outlet}`) ?? 0) + r.paidHours);
        items.push({ kind: "unplanned", outlet: r.outlet, who: r.name, when: r.date, text: `${r.name} worked ${r1(r.paidHours)} hours at ${r.outlet} on ${dayText(r.date)} with no shift on the schedule`, cost: Math.round(r.paidHours * r.pay) });
      }
    }
    // Planned and not worked: the schedule's own no-shows, and shifts nobody clocked in for.
    for (const s of shifts.filter((x) => x.status === "out" && x.why === "No-show" && x.person))
      items.push({ kind: "noshow", outlet: s.outlet, who: s.person!, when: s.date, text: `${s.person} didn't turn up, ${dayText(s.date)} ${timeText(s.start)} at ${s.outlet}${s.covered ? ", and the shift was covered" : ", not covered"}`, cost: 0 });
    for (const s of expected.filter((x) => !used.has(x) && !came.has(`${x.date}|${x.person}`) && x.date <= mine.reduce((m, r) => (r.date > m ? r.date : m), "")))
      items.push({ kind: "noshow", outlet: s.outlet, who: s.person, when: s.date, text: `${s.person} was on the schedule ${dayText(s.date)} ${timeText(s.start)} at ${s.outlet} but didn't clock in`, cost: 0 });
    vs.set(week, { planned: Math.round(sumOf(expected, (s) => hoursOf(s) - (hoursOf(s) >= k.limits.breakAfter ? k.limits.breakMinutes / 60 : 0))), worked: Math.round(sumOf(mine, (r) => r.paidHours)), unplannedHours: r1(unplannedHours) });
  }

  // Overstaffed days: sales per labor hour well below the outlet's usual, so more hours than the sales needed.
  const days = new Map<string, { date: string; outlet: string; hours: number; cost: number }>();
  for (const r of rows) {
    const key = `${r.date}|${r.outlet}`;
    const d = days.get(key) ?? { date: r.date, outlet: r.outlet, hours: 0, cost: 0 };
    d.hours += r.paidHours;
    d.cost += r.paidHours * r.pay;
    days.set(key, d);
  }
  const perOutlet = new Map<string, number[]>();
  for (const d of days.values()) perOutlet.set(d.outlet, [...(perOutlet.get(d.outlet) ?? []), daySales(d.date, d.outlet) / d.hours]);
  const usual = new Map([...perOutlet].map(([o, xs]) => [o, [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]]));
  for (const d of days.values()) {
    const sales = daySales(d.date, d.outlet);
    const splh = sales / d.hours;
    const u = usual.get(d.outlet)!;
    if (splh >= u * 0.85) continue;
    // Hours already counted as not on the schedule aren't counted again here.
    const extra = d.hours - sales / u - (unplannedOn.get(`${d.date}|${d.outlet}`) ?? 0);
    if (extra < 1) continue;
    items.push({ kind: "overstaffed", outlet: d.outlet, when: d.date, text: `${d.outlet}, ${dayText(d.date)}: ${Math.round(d.hours)} hours for ${usd(sales)} in sales, about ${Math.round(extra)} more hours than a usual day there`, cost: Math.round(extra * (d.cost / d.hours)) });
  }

  // Missed meal breaks: a rule broken, and where meal-break premiums apply (California: an hour's pay) a cost too.
  // My restaurant → Limits → "Missed meal break costs (hours of pay)"; 0 lists them without a cost.
  const premium = k.limits.breakPremiumHours ?? 0;
  for (const r of rows.filter((x) => x.breakSkipped)) items.push({ kind: "break", outlet: r.outlet, who: r.name, when: r.date, text: `${r.name} worked ${r1((r.clockOut - r.clockIn) / 60)} hours with no meal break, ${dayText(r.date)} at ${r.outlet}${premium ? `: ${premium === 1 ? "an hour's" : `${premium} hours'`} pay owed as a meal-break premium` : ""}`, cost: Math.round(premium * r.pay) });

  // Overtime and clock-ins are counted per week; everything else on its day.
  const weekOf = (i: LeakItem) => (i.kind === "overtime" || i.kind === "clock" ? i.when : isoDay(mondayMs(i.when)));
  const sum = (list: LeakItem[], kind?: LeakKind) => sumOf(kind ? list.filter((i) => i.kind === kind) : list, (i) => i.cost);

  const weekRows = weeks.map((w) => {
    const mine = rows.filter((r) => isoDay(mondayMs(r.date)) === w);
    const sales = sumOf(k.outlets, (o) => sumOf([0, 1, 2, 3, 4, 5, 6], (i) => daySales(isoDay(mondayMs(w) + i * DAY), o.name)));
    const labor = sumOf(mine, (r) => r.paidHours * r.pay) + sum(items.filter((i) => i.kind === "overtime" && i.when === w));
    const leak = items.filter((i) => weekOf(i) === w);
    return { start: w, label: weekLabel(mondayMs(w)), sales: Math.round(sales), labor: Math.round(labor), laborPct: r1((labor / sales) * 100), hours: Math.round(sumOf(mine, (r) => r.paidHours)), leak: sum(leak), overtime: sum(leak, "overtime"), clock: sum(leak, "clock"), overstaffed: sum(leak, "overstaffed"), breaks: sum(leak, "break"), unplanned: sum(leak, "unplanned") };
  });

  const now = items.filter((i) => weekOf(i) === latest);
  const latestRows = rows.filter((r) => isoDay(mondayMs(r.date)) === latest);
  const byOutlet = k.outlets
    .map((o) => {
      const mine = latestRows.filter((r) => r.outlet === o.name);
      const leak = now.filter((i) => i.outlet === o.name);
      const sales = sumOf([0, 1, 2, 3, 4, 5, 6], (i) => daySales(isoDay(mondayMs(latest) + i * DAY), o.name));
      const labor = sumOf(mine, (r) => r.paidHours * r.pay) + sum(leak, "overtime");
      // The dashboard's grid: each day, and each person's clock-ins that week.
      const days = [0, 1, 2, 3, 4, 5, 6].map((i) => {
        const date = isoDay(mondayMs(latest) + i * DAY);
        const on = mine.filter((r) => r.date === date);
        const over = leak.find((x) => x.kind === "overstaffed" && x.when === date);
        return { date, sales: Math.round(daySales(date, o.name)), hours: r1(sumOf(on, (r) => r.paidHours)), labor: Math.round(sumOf(on, (r) => r.paidHours * r.pay)), overstaffed: over ? over.cost : 0, extraHours: over ? Math.round(Number(/about (\d+) more hours/.exec(over.text)?.[1] ?? 0)) : 0 };
      });
      const people = [...new Set(mine.map((r) => r.name))]
        .map((name) => {
          const theirs = mine.filter((r) => r.name === name);
          const cost = sumOf(
            leak.filter((x) => x.who === name),
            (x) => x.cost,
          );
          return {
            name,
            role: theirs[0].role,
            hours: r1(sumOf(theirs, (r) => r.paidHours)),
            leak: cost,
            shifts: theirs.map((r) => ({ date: r.date, from: r.from, to: r.to, clockIn: r.clockIn, clockOut: r.clockOut, early: r.from - r.clockIn > GRACE ? r.from - r.clockIn : 0, late: r.clockOut - r.to > GRACE ? r.clockOut - r.to : 0, noBreak: r.breakSkipped, stayedFor: r.stayedFor })),
          };
        })
        .sort((a, b) => b.leak - a.leak || ROLE_IDS.indexOf(a.role) - ROLE_IDS.indexOf(b.role) || a.name.localeCompare(b.name));
      return { outlet: o.name, manager: k.managers.find((m) => m.id === o.managerId)?.name ?? "", sales: Math.round(sales), hours: Math.round(sumOf(mine, (r) => r.paidHours)), labor: Math.round(labor), laborPct: r1((labor / sales) * 100), overtime: sum(leak, "overtime"), clock: sum(leak, "clock"), overstaffed: sum(leak, "overstaffed"), breaks: leak.filter((i) => i.kind === "break").length, breakCost: sum(leak, "break"), unplanned: sum(leak, "unplanned"), leak: sum(leak), days, people };
    })
    .sort((a, b) => b.leak - a.leak);

  const w = weekRows.at(-1)!;
  const prev = weekRows.at(-2);
  const target = targetPct(costs, w.sales);
  const attention = now.filter((i) => i.cost > 0).sort((a, b) => b.cost - a.cost);
  const breaks = now.filter((i) => i.kind === "break").length;
  const otPeople = now.filter((i) => i.kind === "overtime").length;
  // Who came closest to the limit, when nobody went over: the people to keep off extra shifts.
  const most = [...ot.values()].filter((x) => x.week === latest).sort((a, b) => b.hours - a.hours)[0];
  const closest = most ? { name: most.name, outlet: most.outlet, hours: r1(most.hours) } : null;
  const clockPeople = now.filter((i) => i.kind === "clock").length;
  const overDays = now.filter((i) => i.kind === "overstaffed").length;
  // Schedule vs actual for the latest week, when it has a schedule.
  const v = vs.get(latest);
  const count = (kind: LeakKind) => now.filter((i) => i.kind === kind).length;
  const vsSchedule = v ? { ...v, noShows: count("noshow"), swaps: count("swap"), unplanned: count("unplanned"), unplannedCost: sum(now, "unplanned"), items: now.filter((i) => i.kind === "noshow" || i.kind === "swap" || i.kind === "unplanned").sort((a, b) => b.cost - a.cost || a.when.localeCompare(b.when)).slice(0, 10) } : null;
  const avg4 = weekRows.length > 1 ? Math.round(sumOf(weekRows.slice(0, -1), (x) => x.leak) / (weekRows.length - 1)) : null;
  return {
    weekStart: latest,
    weekLabel: w.label,
    target: { pct: r1(target), text: targetText(costs) },
    totals: { ...w, breaks, otPeople, clockPeople, overDays, closest, limit: k.limits.maxHours },
    previous: prev ? { label: prev.label, leak: prev.leak, laborPct: prev.laborPct } : null,
    weeks: weekRows,
    byOutlet,
    attention: attention.slice(0, 12),
    breaks: now.filter((i) => i.kind === "break").slice(0, 8),
    vsSchedule,
    summary: { week: w.label, labor: w.labor, sales: w.sales, laborPct: w.laborPct, target: targetText(costs), leak: w.leak, overtime: w.overtime, clock: w.clock, overstaffed: w.overstaffed, missedBreaks: breaks, missedBreakCost: w.breaks, vsSchedule: vsSchedule ? `${vsSchedule.planned} hours planned, ${vsSchedule.worked} worked; ${plural(vsSchedule.noShows, "no-show")}, ${plural(vsSchedule.swaps, "swap")}, ${plural(vsSchedule.unplanned, "shift")} not on the schedule (${usd(vsSchedule.unplannedCost)})` : "No schedule for this week", earlierWeeks: weekRows.length - 1, earlierWeeksAverageLeak: avg4, topItems: attention.slice(0, 6).map((i) => `${i.text} (${usd(i.cost)})`), outlets: byOutlet.slice(0, 4).map((o) => `${o.outlet}: ${usd(o.leak)} leaked, labor ${o.laborPct}% of sales`) },
    fmt: {
      week: w.label,
      labor: `${usd(w.labor)} · ${w.laborPct}% of sales (target ${targetText(costs)})`,
      leak: `${usd(w.leak)}${avg4 != null ? `, against ${usd(avg4)} a week on average before` : ""}`,
      overtime: otPeople ? `${usd(w.overtime)} · ${otPeople} ${otPeople === 1 ? "person" : "people"} over ${k.limits.maxHours} hours` : `none · nobody over ${k.limits.maxHours} hours${closest ? `, closest ${closest.name} at ${closest.hours}` : ""}`,
      clock: `${usd(w.clock)} · ${clockPeople} ${clockPeople === 1 ? "person" : "people"} clocked in early or out late`,
      overstaffed: `${usd(w.overstaffed)} · ${overDays} ${overDays === 1 ? "day" : "days"} with more hours than the sales needed`,
      breaks: breaks ? `\n🍽 ${breaks} long ${breaks === 1 ? "shift" : "shifts"} with no meal break${w.breaks ? ` · ${usd(w.breaks)}` : ""}` : "",
      vsSchedule: vsSchedule ? `\n📋 Vs schedule: ${vsSchedule.planned.toLocaleString("en-US")} h planned, ${vsSchedule.worked.toLocaleString("en-US")} h worked · ${plural(vsSchedule.noShows, "no-show")} · ${plural(vsSchedule.swaps, "swap")} · ${plural(vsSchedule.unplanned, "shift")} not on it${vsSchedule.unplannedCost ? ` (${usd(vsSchedule.unplannedCost)})` : ""}` : "",
      top: attention.length ? attention.slice(0, 3).map((i) => `• ${i.text}: ${usd(i.cost)}`).join("\n") : "• Nothing over the schedule this week",
    },
  };
}
export type Leakage = ReturnType<typeof findLeakage>;

// ───────── Forecast ─────────

const PARTS = ["morning", "afternoon"] as const;
type Part = (typeof PARTS)[number];
/** A cafe's sales through the day: breakfast rush, lunch, a quiet afternoon. Weight per hour from 6 AM. */
const CURVE = [0.5, 1.4, 1.8, 1.5, 1.0, 1.1, 1.5, 1.2, 0.7, 0.6, 0.55, 0.5, 0.4, 0.3];
const weightBetween = (from: number, to: number) => {
  let w = 0;
  for (let m = from; m < to; m += 15) w += (CURVE[Math.floor(m / 60) - 6] ?? 0.2) / 4;
  return w;
};

const isWeekend = (iso: string) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay());

/** Each part of the day's opening hours and share of the day's sales. */
function partsOf(o: Knowledge["outlets"][number], date: string, change: number) {
  const open = parseHours(isWeekend(date) ? o.weekends : o.weekdays) ?? [390, 1140];
  const spans = { morning: [open[0], Math.min(open[1], change)], afternoon: [Math.max(open[0], change), open[1]] } as Record<Part, [number, number]>;
  const all = weightBetween(open[0], open[1]);
  return PARTS.map((part) => ({ part, start: spans[part][0], end: spans[part][1], share: all ? weightBetween(...spans[part]) / all : 0.5 }));
}

const needsFor = (k: Knowledge, date: string, part: Part) => k.shifts.needs[`${isWeekend(date) ? "weekend" : "weekday"}${part === "morning" ? "Morning" : "Afternoon"}`];

/** Same weekday over the 4 weeks before `monday`, and how busy the day should be: what the Schedule agent expects too. */
const expectedSales = (date: string, outlet: string, monday: number) => {
  const i = Math.round((Date.parse(`${date}T00:00:00Z`) - monday) / DAY);
  const base = sumOf([1, 2, 3, 4], (w) => daySales(isoDay(monday + (i - w * 7) * DAY), outlet)) / 4;
  return base * (1 + demandFor(date, outlet));
};

/** How many people each shift of a week needs, from expected sales and the sales per person the outlet usually has. */
/**
 * `scheduled`: the Schedule agent's shifts for the forecast week, when it has built it. Each part of the day is then
 * compared with the forecast, as Labor leakage compares the schedule with the clock-ins: more people than the sales
 * need is the leakage the schedule will cause if it holds; fewer is a shift the sales may outrun.
 */
export function forecastLabor(rows: Punch[], k: Knowledge, costs: Costs, now = new Date(), scheduled: SeenShift[] | null = null) {
  const change = parseTime(k.shifts.changeover) ?? 14 * 60;
  const nextMonday = lastWeekMonday(now) + 14 * DAY;
  const dates = Array.from({ length: 7 }, (_, i) => isoDay(nextMonday + i * DAY));

  // Sales per person on each part of the day, per outlet, from the clock-ins: what the outlet usually does.
  const crew = new Map<string, Set<string>>();
  for (const r of rows) {
    const part: Part = r.from < change ? "morning" : "afternoon";
    const key = `${r.outlet}|${r.date}|${part}`;
    crew.set(key, (crew.get(key) ?? new Set()).add(r.name));
  }
  const perPerson = new Map<string, number[]>();
  for (const [key, people] of crew) {
    const [outlet, date, part] = key.split("|") as [string, string, Part];
    const o = k.outlets.find((x) => x.name === outlet);
    if (!o) continue;
    const share = partsOf(o, date, change).find((p) => p.part === part)!.share;
    const pk = `${outlet}|${part}`;
    perPerson.set(pk, [...(perPerson.get(pk) ?? []), (daySales(date, outlet) * share) / people.size]);
  }
  const usualPer = (outlet: string, part: Part) => {
    const xs = perPerson.get(`${outlet}|${part}`) ?? [];
    return xs.length ? sumOf(xs, (x) => x) / xs.length : null;
  };

  // How close the forecast came over the last 4 full weeks: each day forecast from the 4 weeks before it.
  const errs: number[] = [];
  for (let w = 0; w < 4; w++) {
    const monday = lastWeekMonday(now) - w * 7 * DAY;
    for (let i = 0; i < 7; i++)
      for (const o of k.outlets) {
        const date = isoDay(monday + i * DAY);
        const actual = daySales(date, o.name);
        errs.push(Math.abs(expectedSales(date, o.name, monday) - actual) / actual);
      }
  }
  const off = Math.round((sumOf(errs, (x) => x) / errs.length) * 1000) / 10;
  const within10 = Math.round((errs.filter((x) => x <= 0.1).length / errs.length) * 100);

  type Change = { outlet: string; date: string; part: Part; role: RoleId; delta: 1 | -1; planned: number; needed: number; sales: number; hours: number; cost: number; text: string };
  const changes: Change[] = [];
  const grid = k.outlets.map((o) => {
    const days = dates.map((date) => {
      const sales = expectedSales(date, o.name, nextMonday);
      const parts = partsOf(o, date, change).map(({ part, start, end, share }) => {
        const needs = needsFor(k, date, part);
        const planned = sumOf(ROLE_IDS, (r) => needs[r]);
        const per = usualPer(o.name, part);
        const exact = per ? (sales * share) / per : planned;
        // One more or one fewer barista, only when the sales clearly call for it, never below one barista.
        const delta: 0 | 1 | -1 = exact - planned >= 0.6 ? 1 : planned - exact >= 0.6 && needs.barista > 1 ? -1 : 0;
        const hours = (end - start) / 60;
        if (delta) {
          const cost = Math.round(delta * hours * k.pay.barista);
          changes.push({ outlet: o.name, date, part, role: "barista", delta, planned, needed: planned + delta, sales: Math.round(sales * share), hours, cost, text: `${o.name}, ${dayText(date)} ${part}: ${delta > 0 ? "1 more" : "1 fewer"} ${ROLES.barista.toLowerCase()}, ${planned + delta} people instead of ${planned}, for about ${usd(sales * share)} in sales` });
        }
        const mine = scheduled?.filter((s) => s.outlet === o.name && s.date === date && s.part === part) ?? null;
        const onSchedule = mine ? mine.filter((s) => s.person && s.status !== "out").length : null;
        const unfilled = mine ? mine.filter((s) => !s.person).length : 0;
        return { part, planned, needed: planned + delta, hours, sales: Math.round(sales * share), scheduled: onSchedule, unfilled };
      });
      return { date, day: dayText(date), sales: Math.round(sales), parts };
    });
    const plannedHours = sumOf(days, (d) => sumOf(d.parts, (p) => p.planned * p.hours));
    const neededHours = sumOf(days, (d) => sumOf(d.parts, (p) => p.needed * p.hours));
    const rate = (date: string, part: Part) => sumOf(ROLE_IDS, (r) => needsFor(k, date, part)[r] * k.pay[r]);
    const plannedCost = sumOf(days, (d) => sumOf(d.parts, (p) => p.hours * rate(d.date, p.part)));
    const neededCost = plannedCost + sumOf(
      changes.filter((c) => c.outlet === o.name),
      (c) => c.cost,
    );
    const sales = sumOf(days, (d) => d.sales);
    return { outlet: o.name, manager: k.managers.find((m) => m.id === o.managerId)?.name ?? "", sales: Math.round(sales), plannedHours: Math.round(plannedHours), neededHours: Math.round(neededHours), plannedCost: Math.round(plannedCost), neededCost: Math.round(neededCost), laborPct: r1((neededCost / sales) * 100), changes: changes.filter((c) => c.outlet === o.name).length, days };
  });

  const avgPay = sumOf(ROLE_IDS, (r) => k.pay[r]) / ROLE_IDS.length;
  const sales = sumOf(grid, (g) => g.sales);
  const plannedCost = sumOf(grid, (g) => sumOf(g.days, (d) => sumOf(d.parts, (p) => p.hours * sumOf(ROLE_IDS, (r) => needsFor(k, d.date, p.part)[r] * k.pay[r]))));
  const neededCost = plannedCost + sumOf(changes, (c) => c.cost);
  const more = changes.filter((c) => c.delta > 0);
  const fewer = changes.filter((c) => c.delta < 0);
  const lastWeek = sumOf(k.outlets, (o) => sumOf([0, 1, 2, 3, 4, 5, 6], (i) => daySales(isoDay(lastWeekMonday(now) + i * DAY), o.name)));
  const label = weekLabel(nextMonday);
  const sorted = [...changes].sort((a, b) => a.date.localeCompare(b.date) || a.outlet.localeCompare(b.outlet));

  // The forecast against the schedule the Schedule agent built for the week.
  type Gap = { kind: "over" | "short"; outlet: string; date: string; part: Part; scheduled: number; needed: number; unfilled: number; hours: number; cost: number; text: string };
  const gaps: Gap[] = [];
  for (const g of grid)
    for (const d of g.days)
      for (const pt of d.parts) {
        if (pt.scheduled == null || pt.scheduled === pt.needed) continue;
        const extra = pt.scheduled - pt.needed;
        const where = `${g.outlet}, ${d.day} ${pt.part}`;
        gaps.push(
          extra > 0
            ? { kind: "over", outlet: g.outlet, date: d.date, part: pt.part, scheduled: pt.scheduled, needed: pt.needed, unfilled: pt.unfilled, hours: pt.hours, cost: Math.round(extra * pt.hours * k.pay.barista), text: `${where}: ${pt.scheduled} people on the schedule, the forecast needs ${pt.needed} for about ${usd(pt.sales)} in sales` }
            : { kind: "short", outlet: g.outlet, date: d.date, part: pt.part, scheduled: pt.scheduled, needed: pt.needed, unfilled: pt.unfilled, hours: pt.hours, cost: 0, text: `${where}: ${pt.scheduled} ${pt.scheduled === 1 ? "person" : "people"} on the schedule, the forecast needs ${pt.needed}${pt.unfilled ? ` (${pt.unfilled} ${pt.unfilled === 1 ? "shift" : "shifts"} still unfilled)` : ""}` },
        );
      }
  const overs = gaps.filter((x) => x.kind === "over");
  const shorts = gaps.filter((x) => x.kind === "short");
  const vsSchedule = scheduled
    ? {
        scheduledHours: Math.round(sumOf(grid, (g) => sumOf(g.days, (d) => sumOf(d.parts, (pt) => (pt.scheduled ?? 0) * pt.hours)))),
        neededHours: sumOf(grid, (g) => g.neededHours),
        over: overs.length,
        short: shorts.length,
        unfilled: sumOf(grid, (g) => sumOf(g.days, (d) => sumOf(d.parts, (pt) => pt.unfilled))),
        extraCost: sumOf(overs, (x) => x.cost),
        items: [...overs.sort((a, b) => b.cost - a.cost), ...shorts.sort((a, b) => b.needed - b.scheduled - (a.needed - a.scheduled) || a.date.localeCompare(b.date))].slice(0, 12),
      }
    : null;
  const vsText = !vsSchedule
    ? null
    : !gaps.length
      ? `matches the forecast on every shift (${vsSchedule.scheduledHours.toLocaleString("en-US")} h)`
      : `${vsSchedule.scheduledHours.toLocaleString("en-US")} h on the schedule, ${vsSchedule.neededHours.toLocaleString("en-US")} h needed · ${vsSchedule.over} ${vsSchedule.over === 1 ? "shift" : "shifts"} with more people than the sales need${vsSchedule.extraCost ? ` (${usd(vsSchedule.extraCost)})` : ""} · ${vsSchedule.short} with fewer${vsSchedule.unfilled ? `, ${vsSchedule.unfilled} still unfilled` : ""}`;
  return {
    weekStart: isoDay(nextMonday),
    weekLabel: label,
    target: { pct: r1(targetPct(costs, sales)), text: targetText(costs) },
    accuracy: { off, within10, days: errs.length },
    totals: { sales: Math.round(sales), lastWeek: Math.round(lastWeek), plannedHours: sumOf(grid, (g) => g.plannedHours), neededHours: sumOf(grid, (g) => g.neededHours), plannedCost: Math.round(plannedCost), neededCost: Math.round(neededCost), plannedPct: r1((plannedCost / sales) * 100), neededPct: r1((neededCost / sales) * 100), more: more.length, fewer: fewer.length, saved: -sumOf(fewer, (c) => c.cost), added: sumOf(more, (c) => c.cost), avgPay: r1(avgPay) },
    outlets: grid,
    changes: sorted,
    vsSchedule,
    summary: { vsSchedule: vsText ?? "Next week's schedule isn't built yet", biggestScheduleGaps: vsSchedule?.items.slice(0, 4).map((x) => `${x.text}${x.cost ? ` (${usd(x.cost)})` : ""}`) ?? [], week: label, expectedSales: Math.round(sales), lastWeekSales: Math.round(lastWeek), forecastOffLast4Weeks: `${off}%`, daysWithin10Percent: `${within10}%`, plannedLaborPct: r1((plannedCost / sales) * 100), forecastLaborPct: r1((neededCost / sales) * 100), target: targetText(costs), shiftsNeedingMore: more.length, shiftsNeedingFewer: fewer.length, changes: sorted.slice(0, 8).map((c) => c.text) },
    fmt: {
      week: label,
      sales: `${usd(sales)} expected (last week ${usd(lastWeek)})`,
      accuracy: `Off by ${off}% on a typical day over the last 4 weeks, within 10% on ${within10}% of days`,
      labor: `${usd(plannedCost)} as you staff it now (${r1((plannedCost / sales) * 100)}% of sales) → ${usd(neededCost)} as the forecast staffs it (${r1((neededCost / sales) * 100)}%)`,
      changes: sorted.length ? `${sorted.slice(0, 6).map((c) => `• ${c.text}`).join("\n")}${sorted.length > 6 ? `\n…and ${sorted.length - 6} more` : ""}` : "• Your staffing fits every shift",
      counts: `${more.length} ${more.length === 1 ? "shift needs" : "shifts need"} one more, ${fewer.length} one fewer`,
      vsSchedule: vsText ? `\n📋 Vs the schedule: ${vsText}` : "\n📋 Next week's schedule isn't built yet: the Schedule agent builds it on Thursday",
    },
  };
}
export type LaborForecast = ReturnType<typeof forecastLabor>;

/** For the engine: the steps' settings in, the reports out. Clock-ins are Get Clock-ins' rows or a Timesheets sheet's. */
export async function leakageFrom(rows: unknown, now = new Date()) {
  const [k, costs] = await Promise.all([getKnowledge(), getCosts()]);
  const punches = fullWeeks(asPunches(rows, k), 4, now);
  return findLeakage(punches, k, costs, await plannedFor(punches, now));
}
export async function forecastFrom(rows: unknown, now = new Date()) {
  const week = isoDay(lastWeekMonday(now) + 14 * DAY);
  const [k, costs, v] = await Promise.all([getKnowledge(), getCosts(), scheduleView(week, now)]);
  return forecastLabor(fullWeeks(asPunches(rows, k), 4, now), k, costs, now, v.week?.weekStart === week ? v.week.shifts : null);
}

// ───────── Overtime watch ─────────

/** Paid hours of a planned shift: its length less the meal break, on shifts long enough for one. */
const plannedHours = (s: Pick<Shift, "start" | "end">, k: Knowledge) => hoursOf(s) - (hoursOf(s) >= k.limits.breakAfter ? k.limits.breakMinutes / 60 : 0);

/**
 * Who will go over the weekly limit if they work the rest of this week's schedule: hours clocked so far plus the
 * scheduled shifts after the last day in the clock-ins. Runs daily, so overtime shows before it's paid.
 */
export async function watchOvertime(rows: unknown, now = new Date()) {
  const k = await getKnowledge();
  const monday = isoDay(lastWeekMonday(now) + 7 * DAY);
  const mine = asPunches(rows, k).filter((r) => isoDay(mondayMs(r.date)) === monday);
  const v = await scheduleView(monday, now);
  const shifts = v.week?.weekStart === monday ? v.week.shifts : [];
  const through = mine.reduce((m, r) => (r.date > m ? r.date : m), "");
  const ahead = shifts.filter((s): s is SeenShift & { person: string } => !!s.person && s.status !== "out" && s.date > (through || isoDay(Date.parse(`${monday}T00:00:00Z`) - DAY)));
  const limit = k.limits.maxHours;
  const people = [...new Set([...mine.map((r) => r.name), ...ahead.map((s) => s.person)])].map((name) => {
    const clocked = r1(sumOf(mine.filter((r) => r.name === name), (r) => r.paidHours));
    const theirs = ahead.filter((s) => s.person === name);
    const scheduled = r1(sumOf(theirs, (s) => plannedHours(s, k)));
    const first = mine.find((r) => r.name === name) ?? theirs[0];
    const role = ("role" in first ? first.role : "barista") as RoleId;
    const pay = mine.find((r) => r.name === name)?.pay ?? k.pay[role];
    const projected = r1(clocked + scheduled);
    const over = r1(Math.max(0, projected - limit));
    return { name, outlet: first.outlet, role, clocked, scheduled, shiftsLeft: theirs.length, projected, over, cost: Math.round(over * pay * 0.5) };
  });
  const over = people.filter((p) => p.over > 0.05).sort((a, b) => b.over - a.over);
  const close = people.filter((p) => p.over <= 0.05 && p.projected >= limit - 2).sort((a, b) => b.projected - a.projected);
  // Nobody over or close: who has the most hours on track, so the message still says how near the week runs.
  const most = over.length || close.length ? [] : [...people].sort((a, b) => b.projected - a.projected).slice(0, 3);
  const label = weekLabel(Date.parse(`${monday}T00:00:00Z`));
  const line = (p: (typeof people)[number]) => `${p.name} (${p.outlet}): ${p.clocked} h so far + ${p.scheduled} h scheduled = ${p.projected} h`;
  return {
    weekStart: monday,
    weekLabel: label,
    through: through || null,
    hasSchedule: shifts.length > 0,
    limit,
    over,
    close: close.slice(0, 8),
    most,
    totals: { people: people.length, over: over.length, close: close.length, cost: sumOf(over, (p) => p.cost) },
    summary: { week: label, clockInsThrough: through ? dayText(through) : "no clock-ins yet this week", limit, overCount: over.length, closeCount: close.length, extraCost: usd(sumOf(over, (p) => p.cost)), over: over.slice(0, 6).map((p) => `${line(p)}, ${p.over} h over ${limit} (about ${usd(p.cost)} extra)`), close: close.slice(0, 4).map(line), mostHours: most.map(line) },
    fmt: {
      week: label,
      through: through ? `Clock-ins through ${dayText(through)}${shifts.length ? ", then the schedule" : ""}` : "No clock-ins yet this week",
      over: over.length ? over.slice(0, 6).map((p) => `• ${line(p)}, <b>${p.over} h over ${limit}</b> (about ${usd(p.cost)} extra)`).join("\n") : `• Nobody is on track to go over ${limit} hours this week`,
      close: close.length ? `\n\n👀 <b>Close to ${limit}</b>\n${close.slice(0, 4).map((p) => `• ${line(p)}`).join("\n")}` : most.length ? `\n\n👀 <b>Most hours this week</b>\n${most.map((p) => `• ${line(p)}, ${r1(limit - p.projected)} h under ${limit}`).join("\n")}` : "",
      cost: over.length ? `${usd(sumOf(over, (p) => p.cost))} in overtime if the schedule holds` : "No overtime on the schedule",
    },
  };
}
export type OvertimeWatch = Awaited<ReturnType<typeof watchOvertime>>;

// ───────── Payroll check ─────────
// In the product pay comes from the payroll provider. Until that's connected, a Payroll sheet stands in for it:
// scripts/moncafe-payroll.ts writes one, with a few problems planted the way they happen.

const PAYROLL_COLUMNS = ["Week starting", "Name", "Hours paid"];
export type PayKind = "overpaid" | "underpaid" | "ghost" | "missing" | "rate";
export type PayItem = { kind: PayKind; name: string; outlet: string; text: string; cost: number; owed: number };

/** The latest pay week in the Payroll sheet against the clock-ins: hours paid vs hours clocked, and pay rates. */
export function checkPayroll(punches: Punch[], payroll: Record<string, unknown>[], k: Knowledge) {
  if (!payroll.length) throw new SheetError("The Payroll sheet has no rows. Connect Read payroll's output, e.g. {{step_2['rows']}}.");
  const cell = cells(payroll, PAYROLL_COLUMNS);
  const pay = payroll.flatMap((r) => {
    const day = toIsoDay(cell(r, "Week starting"));
    const name = cell(r, "Name");
    const hours = numOf(cell(r, "Hours paid"));
    if (!day || !name || hours == null) return [];
    const rate = numOf(cell(r, "Pay per hour"));
    const gross = numOf(cell(r, "Gross pay"));
    return [{ week: isoDay(mondayMs(day)), name, outlet: cell(r, "Outlet"), hours, rate, gross }];
  });
  if (!pay.length) throw new SheetError('No payroll rows with a "Week starting" date, a name and "Hours paid".');
  const week = pay.reduce((m, p) => (p.week > m ? p.week : m), "");
  const paid = pay.filter((p) => p.week === week);
  const clocked = punches.filter((r) => isoDay(mondayMs(r.date)) === week);
  if (!clocked.length) throw new SheetError(`No clock-ins for the week of ${weekLabel(mondayMs(week))}, the latest week in the Payroll sheet. The two sheets need the same weeks.`);
  const limit = k.limits.maxHours;
  const items: PayItem[] = [];
  const names = [...new Set([...paid.map((p) => p.name), ...clocked.map((r) => r.name)])];
  const people = names.map((name) => {
    const theirs = clocked.filter((r) => r.name === name);
    const row = paid.find((p) => p.name === name);
    const role = theirs[0]?.role ?? null;
    const outlet = row?.outlet || theirs[0]?.outlet || "";
    const hours = r1(sumOf(theirs, (r) => r.paidHours));
    const rate = row?.rate ?? theirs[0]?.pay ?? (role ? k.pay[role] : 0);
    const expectedRate = role ? k.pay[role] : null;
    // What the clocked hours come to, overtime at time and a half: what payroll should show.
    const owedGross = hours * rate + Math.max(0, hours - limit) * rate * 0.5;
    const gross = row ? (row.gross ?? row.hours * rate + Math.max(0, row.hours - limit) * rate * 0.5) : 0;
    let kind: PayKind | null = null;
    if (!row) {
      kind = "missing";
      items.push({ kind, name, outlet, text: `${name} clocked ${hours} hours at ${outlet} but isn't on payroll`, cost: 0, owed: Math.round(owedGross) });
    } else if (!theirs.length) {
      kind = "ghost";
      items.push({ kind, name, outlet, text: `${name} is paid for ${row.hours} hours${outlet ? ` at ${outlet}` : ""} with no clock-ins that week`, cost: Math.round(gross), owed: 0 });
    } else {
      const diff = r1(row.hours - hours);
      if (diff > 0.25) {
        kind = "overpaid";
        items.push({ kind, name, outlet, text: `${name} is paid for ${row.hours} hours but clocked ${hours}: ${diff} hours more`, cost: Math.round(diff * rate), owed: 0 });
      } else if (diff < -0.25) {
        kind = "underpaid";
        items.push({ kind, name, outlet, text: `${name} clocked ${hours} hours but is paid for ${row.hours}: ${-diff} hours short`, cost: 0, owed: Math.round(-diff * rate) });
      }
      if (expectedRate != null && Math.abs(rate - expectedRate) >= 0.01) {
        const extra = Math.round((rate - expectedRate) * row.hours);
        kind ??= "rate";
        items.push({ kind: "rate", name, outlet, text: `${name} is paid $${rate.toFixed(2)} an hour, but a ${ROLES[role!].toLowerCase()}'s pay in My restaurant is $${expectedRate.toFixed(2)}`, cost: Math.max(0, extra), owed: Math.max(0, -extra) });
      }
    }
    return { name, outlet, role, clocked: hours, paid: row?.hours ?? 0, rate, expectedRate, gross: Math.round(gross), diff: r1((row?.hours ?? 0) - hours), kind };
  });
  people.sort((a, b) => Number(!!b.kind) - Number(!!a.kind) || Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name));
  const ranked = [...items].sort((a, b) => b.cost + b.owed - (a.cost + a.owed));
  const label = weekLabel(mondayMs(week));
  const count = (kind: PayKind) => items.filter((i) => i.kind === kind).length;
  const over = sumOf(items, (i) => i.cost);
  const owed = sumOf(items, (i) => i.owed);
  const payrollTotal = sumOf(people, (p) => p.gross);
  return {
    weekStart: week,
    weekLabel: label,
    totals: { people: people.length, payroll: payrollTotal, hoursPaid: r1(sumOf(paid, (p) => p.hours)), hoursClocked: r1(sumOf(clocked, (r) => r.paidHours)), overpaid: over, owed, problems: items.length, ghost: count("ghost"), missing: count("missing"), rate: count("rate"), overpaidPeople: count("overpaid"), underpaidPeople: count("underpaid") },
    items: ranked.slice(0, 20),
    people,
    summary: { week: label, payroll: usd(payrollTotal), hoursPaid: r1(sumOf(paid, (p) => p.hours)), hoursClocked: r1(sumOf(clocked, (r) => r.paidHours)), paidForHoursNotWorked: usd(over), owedToStaff: usd(owed), problems: ranked.slice(0, 6).map((i) => `${i.text}${i.cost ? ` (${usd(i.cost)} paid extra)` : i.owed ? ` (${usd(i.owed)} owed)` : ""}`) },
    fmt: {
      week: label,
      payroll: `${usd(payrollTotal)} · ${people.length} people · ${r1(sumOf(paid, (p) => p.hours)).toLocaleString("en-US")} h paid, ${r1(sumOf(clocked, (r) => r.paidHours)).toLocaleString("en-US")} h clocked`,
      overpaid: over ? `${usd(over)} for hours or pay that the clock-ins don't support` : "Nothing paid beyond the clock-ins",
      owed: owed ? `${usd(owed)} that staff clocked but aren't paid` : "Everyone clocked is paid",
      counts: `${plural(count("overpaid") + count("ghost"), "person")} paid too much, ${plural(count("underpaid") + count("missing"), "person")} too little, ${plural(count("rate"), "wrong rate")}`,
      top: ranked.length ? ranked.slice(0, 4).map((i) => `• ${i.text}${i.cost ? `: ${usd(i.cost)}` : i.owed ? `: ${usd(i.owed)} owed` : ""}`).join("\n") : "• Payroll matches the clock-ins",
    },
  };
}
export type PayrollCheck = ReturnType<typeof checkPayroll>;

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : one === "person" ? "people" : `${one}s`}`;

export async function payrollFrom(timesheets: unknown, payroll: unknown, now = new Date()) {
  const k = await getKnowledge();
  return checkPayroll(asPunches(timesheets, k).filter((r) => isoDay(mondayMs(r.date)) <= isoDay(lastWeekMonday(now))), Array.isArray(payroll) ? (payroll as Record<string, unknown>[]) : [], k);
}

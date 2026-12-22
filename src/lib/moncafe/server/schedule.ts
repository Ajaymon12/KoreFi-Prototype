// Mon' Cafe's staff schedule (korefi → Build Schedule): next week's shifts for every outlet, from the Staff sheet and
// My restaurant (outlet hours, staff per shift, rules). `canWork` is the one rule check, used to build the schedule and to
// find cover when someone can't work (server/invites). A shift nobody can take within the rules stays open; a rule is
// never broken to fill it.

import { parseHours, parseTime, ROLE_IDS, ROLES, timeText, type Knowledge, type Limits, type RoleId } from "../knowledge";
import { DAY, isoDay, lastWeekMonday, weekLabel } from "../time";
import { dayFor, noise, usd } from "./data";
import type { Costs } from "./costs";

type Row = Record<string, string>;
/** From the Past shifts sheet: how often they were asked to cover and said yes, and how often they didn't turn up. */
export type StaffRecord = { asked: number; yes: number; noShows: number };
/** `off`: days off a manager approved. `days`: 0 = Sunday. `from`/`to`: minutes after midnight they're available. */
/** `secondJob`: never asked to cover a shift (they're still scheduled within their days and hours). `phone`: for calling them. */
/** `hours`: when the sheet gives each day its own hours (Mon…Sun columns): by day (0 = Sunday); a day left out is a day off. */
export type Person = { name: string; outlet: string; role: RoleId; days: number[]; from: number; to: number; maxHours: number; off?: string[]; record?: StaffRecord; secondJob?: boolean; phone?: string; hours?: Partial<Record<number, [number, number]>> };
export type Part = "morning" | "afternoon";
/** `status` starts when the staff are invited. "out": they can't work it and cover is being found. */
/** `ride`: dollars for the ride there and back, when someone from another outlet covers it. */
export type Shift = { date: string; outlet: string; part: Part; role: RoleId; start: number; end: number; person: string | null; status?: "waiting" | "confirmed" | "out"; coverFor?: string; ride?: number };
type Slot = Pick<Shift, "date" | "outlet" | "role" | "start" | "end">;

export const hoursOf = (s: Pick<Shift, "start" | "end">) => (s.end - s.start) / 60;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const dow = (iso: string) => new Date(ms(iso)).getUTCDay();
/** The Monday of a date's week. */
export const mondayOf = (iso: string) => isoDay(ms(iso) - ((dow(iso) + 6) % 7) * DAY);
export const dayText = (iso: string) => new Date(ms(iso)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const shiftText = (s: Pick<Shift, "date" | "start" | "end">) => `${dayText(s.date)}, ${timeText(s.start)}–${timeText(s.end)}`;

/** Whether someone can take a shift, given the shifts they already have (any week). */
export function canWork(p: Person, s: Slot, theirs: Pick<Shift, "date" | "start" | "end">[], limits: Limits): boolean {
  if (p.role !== s.role || p.off?.includes(s.date) || !p.days.includes(dow(s.date)) || s.start < p.from || s.end > p.to) return false;
  const day = p.hours?.[dow(s.date)];
  if (p.hours && (!day || s.start < day[0] || s.end > day[1])) return false;
  const week = theirs.filter((t) => mondayOf(t.date) === mondayOf(s.date));
  if (week.some((t) => t.date === s.date) || week.length + 1 > limits.maxDays) return false;
  if (week.reduce((h, t) => h + hoursOf(t), hoursOf(s)) > Math.min(p.maxHours, limits.maxHours)) return false;
  const at = (x: Pick<Shift, "date" | "start" | "end">) => [ms(x.date) / 60_000 + x.start, ms(x.date) / 60_000 + x.end];
  const [start, end] = at(s);
  return theirs.every((t) => {
    const [a, b] = at(t);
    return start - b >= limits.minRest * 60 || a - end >= limits.minRest * 60;
  });
}

// ───────── The Staff sheet ─────────

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** "Mon–Fri" · "Mon, Wed, Sat" · "All" → days; null if it can't be read. */
export function parseDays(text: string): number[] | null {
  if (/^\s*(all|every ?day|any)\s*$/i.test(text)) return [0, 1, 2, 3, 4, 5, 6];
  const day = (t: string) => DAY_NAMES.indexOf(t.trim().slice(0, 3).toLowerCase());
  const out = new Set<number>();
  for (const part of text.split(/[,;/&]+/).filter((x) => x.trim())) {
    const [a, b] = part.split(/\s*[–—-]\s*/);
    const from = day(a);
    const to = b === undefined ? from : day(b);
    if (from < 0 || to < 0) return null;
    for (let d = from; ; d = (d + 1) % 7) {
      out.add(d);
      if (d === to) break;
    }
  }
  return out.size ? [...out] : null;
}

const COLUMNS = ["Name", "Outlet", "Role", "Days", "From", "To", "Max hours"];
/** Optional: each day's own hours, Monday first. */
const DAY_COLUMNS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The sheet's people, and the rows that couldn't be read (said in the schedule, not dropped silently). */
export function parseStaff(rows: unknown, outlets: string[]): { people: Person[]; problems: string[] } {
  if (!Array.isArray(rows) || !rows.length) throw new Error("The Staff sheet has no rows.");
  const missing = COLUMNS.filter((c) => !(c in (rows[0] as Row)));
  if (missing.length) throw new Error(`The Staff sheet is missing: ${missing.join(", ")}. Its columns are: ${Object.keys(rows[0] as Row).join(", ")}.`);
  const people: Person[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  (rows as Row[]).forEach((r, i) => {
    const name = r.Name.trim();
    const outlet = outlets.find((o) => o.toLowerCase() === r.Outlet.trim().toLowerCase());
    const role = ROLE_IDS.find((k) => ROLES[k].toLowerCase() === r.Role.trim().toLowerCase());
    const days = parseDays(r.Days);
    const from = parseTime(r.From);
    const to = parseTime(r.To);
    const maxHours = Number(r["Max hours"]);
    const bad = !name ? "no name" : seen.has(name.toLowerCase()) ? "the name is used twice" : !outlet ? "unknown outlet" : !role ? "unknown role" : !days ? "unreadable days" : from === null || to === null ? "unreadable times" : !(maxHours > 0) ? "no max hours" : null;
    if (bad) return void problems.push(`Row ${i + 2}${name ? ` (${name})` : ""}: ${bad}`);
    seen.add(name.toLowerCase());
    // Optional columns, so an older sheet still reads.
    const secondJob = /^(?:y|yes|true|1|x)$/i.test(String(r["Second job"] ?? "").trim());
    const phone = String(r.Phone ?? "").trim();
    // Optional Mon…Sun columns: each day's own hours ("6 AM–2 PM"); empty is a day off. Days, From and To still apply.
    // A row with all of them empty (other outlets, in the same sheet) goes by Days, From and To alone.
    let hours: Person["hours"];
    if (DAY_COLUMNS.some((d) => String(r[d] ?? "").trim())) {
      hours = {};
      for (const [j, d] of DAY_COLUMNS.entries()) {
        const cell = String(r[d] ?? "").trim();
        const h = !cell ? null : /^all(?: day)?$/i.test(cell) ? ([0, 1440] as [number, number]) : parseHours(cell);
        if (cell && !h) return void problems.push(`Row ${i + 2} (${name}): can't read ${d} “${cell}”`);
        if (h) hours[(j + 1) % 7] = h;
      }
    }
    people.push({ name, outlet: outlet!, role: role!, days: days!, from: from!, to: to!, maxHours, ...(secondJob && { secondJob }), ...(phone && { phone }), ...(hours && { hours }) });
  });
  if (!people.length) throw new Error(`No one in the Staff sheet could be read. ${problems[0]}.`);
  return { people, problems };
}

// ───────── The Past shifts sheet ─────────

const PAST_COLUMNS = ["Name", "What happened"];

/**
 * Each person's record. Sick days are in the sheet but never count against anyone: marking people down for being sick
 * can break sick-leave laws. Only answers to cover requests and no-shows do.
 */
export function parseHistory(rows: Row[]): Record<string, StaffRecord> {
  const missing = PAST_COLUMNS.filter((c) => !rows[0] || !(c in rows[0]));
  if (missing.length) throw new Error(`The Past shifts sheet is missing: ${missing.join(", ")}.`);
  const out: Record<string, StaffRecord> = {};
  for (const r of rows) {
    const what = r["What happened"].trim().toLowerCase();
    const p = (out[r.Name.trim()] ??= { asked: 0, yes: 0, noShows: 0 });
    if (what === "covered") p.yes++;
    if (what === "covered" || what === "said no to cover") p.asked++;
    if (what === "no-show") p.noShows++;
  }
  return out;
}

/** 0–1, how likely they are to say yes and turn up. Someone with no record is in the middle. */
export const reliability = (r?: StaffRecord) => ((r?.yes ?? 0) + 1) / ((r?.asked ?? 0) + (r?.noShows ?? 0) + 2);

// ───────── Busy days ─────────

const BUSY = 0.15;
/** How an outlet's day compares with usual (0.2 = 20% busier). Made up, and the same every time for the same day. */
export function demandFor(date: string, outlet: string): number {
  const n = noise(`${date}|${outlet}|demand`);
  const size = BUSY + 0.17 * noise(`${outlet}|${date}|size`);
  return n < 0.07 ? size : n > 0.93 ? -size : 0;
}

// ───────── Build ─────────

/** One outlet's week, filled in a given order: the shifts with the fewest people to choose from go first. */
function fill(slots: Slot[], people: Person[], before: Shift[], limits: Limits, seed: string): (string | null)[] {
  const theirs = new Map(people.map((p) => [p.name, before.filter((s) => s.person === p.name) as Pick<Shift, "date" | "start" | "end">[]]));
  const hours = new Map(people.map((p) => [p.name, 0]));
  const out: (string | null)[] = slots.map(() => null);
  const left = new Set(slots.map((_, i) => i));
  while (left.size) {
    let pick = -1;
    let options: Person[] = [];
    let best = Infinity;
    for (const i of left) {
      const can = people.filter((p) => canWork(p, slots[i], theirs.get(p.name)!, limits));
      const score = can.length + noise(`${seed}|${i}`) * 2;
      if (score < best) [pick, options, best] = [i, can, score];
    }
    left.delete(pick);
    if (!options.length) continue;
    // Whoever has the smallest share of their hours, so part-timers and full-timers both get a fair week.
    const load = (p: Person) => hours.get(p.name)! / Math.min(p.maxHours, limits.maxHours) + noise(`${seed}|${pick}|${p.name}`) * 0.15;
    const who = options.reduce((a, b) => (load(b) < load(a) ? b : a));
    out[pick] = who.name;
    theirs.get(who.name)!.push(slots[pick]);
    hours.set(who.name, hours.get(who.name)! + hoursOf(slots[pick]));
  }
  return out;
}

const TRIES = 40;

/** `before`: the previous week's shifts, so a Sunday close isn't followed by a Monday open. */
export function buildSchedule(rows: unknown, k: Knowledge, costs: Costs, opts: { week: "next" | "this"; before?: Shift[]; now?: Date; records?: Record<string, StaffRecord>; timeOff?: { person: string; date: string }[] }) {
  const { people, problems } = parseStaff(rows, k.outlets.map((o) => o.name));
  for (const p of people) {
    const off = opts.timeOff?.filter((t) => t.person === p.name).map((t) => t.date);
    if (off?.length) p.off = off;
    if (opts.records?.[p.name]) p.record = opts.records[p.name];
  }
  const monday = lastWeekMonday(opts.now) + (opts.week === "this" ? 7 : 14) * DAY;
  const dates = Array.from({ length: 7 }, (_, i) => isoDay(monday + i * DAY));
  const change = parseTime(k.shifts.changeover);
  if (change === null) throw new Error("The changeover time in My restaurant → Team and shifts can't be read.");

  const shifts: Shift[] = [];
  const busy: { outlet: string; date: string; text: string }[] = [];
  for (const o of k.outlets) {
    const slots: (Slot & { part: Part })[] = [];
    for (const date of dates) {
      const weekend = [0, 6].includes(dow(date));
      const open = parseHours(weekend ? o.weekends : o.weekdays);
      if (!open) throw new Error(`${o.name}'s hours in My restaurant can't be read. Write them like “6:30 AM–7 PM”.`);
      const demand = demandFor(date, o.name);
      for (const part of ["morning", "afternoon"] as const) {
        const start = part === "morning" ? open[0] : Math.max(open[0], change);
        const end = part === "morning" ? Math.min(open[1], change) : open[1];
        if (end <= start) continue;
        const needs = k.shifts.needs[`${weekend ? "weekend" : "weekday"}${part === "morning" ? "Morning" : "Afternoon"}`];
        // The morning is the busy shift, so that's where the extra barista goes. Never below one.
        const extra = part === "morning" && demand ? (demand > 0 ? 1 : needs.barista > 1 ? -1 : 0) : 0;
        if (extra) busy.push({ outlet: o.name, date, text: `${o.name}, ${dayText(date)}: ${extra > 0 ? "+1" : "1 fewer"} barista, ${Math.round(Math.abs(demand) * 100)}% ${extra > 0 ? "busier" : "quieter"} than usual` });
        for (const role of ROLE_IDS) for (let n = 0; n < needs[role] + (role === "barista" ? extra : 0); n++) slots.push({ date, outlet: o.name, part, role, start, end });
      }
    }
    const team = people.filter((p) => p.outlet === o.name);
    let best: (string | null)[] | null = null;
    const gapsIn = (a: (string | null)[]) => a.filter((x) => !x).length;
    for (let t = 0; t < TRIES && (!best || gapsIn(best)); t++) {
      const a = fill(slots, team, opts.before ?? [], k.limits, `${dates[0]}|${o.name}|${t}`);
      if (!best || gapsIn(a) < gapsIn(best)) best = a;
    }
    slots.forEach((s, i) => shifts.push({ ...s, person: best![i] }));
  }

  // Expected sales: the same weekday, averaged over the last 4 weeks that are already in, and how busy the day should be.
  const base = lastWeekMonday(opts.now);
  const expected = (outlet: string) => dates.reduce((sum, _, i) => sum + ([0, 1, 2, 3].reduce((n, w) => n + dayFor(isoDay(base + (i - w * 7) * DAY), outlet).reduce((g, c) => g + c.gross, 0), 0) / 4) * (1 + demandFor(isoDay(monday + i * DAY), outlet)), 0);
  const outlets = k.outlets.map((o) => {
    const mine = shifts.filter((s) => s.outlet === o.name);
    const worked = mine.filter((s) => s.person);
    const sales = expected(o.name);
    const cost = worked.reduce((n, s) => n + hoursOf(s) * k.pay[s.role], 0);
    const target = costs.staff.mode === "pct" ? (sales * costs.staff.value) / 100 : (costs.staff.value * 12) / 52;
    return { name: o.name, manager: k.managers.find((m) => m.id === o.managerId)?.name ?? "", shifts: mine.length, open: mine.length - worked.length, hours: Math.round(worked.reduce((n, s) => n + hoursOf(s), 0)), cost: Math.round(cost), sales: Math.round(sales), laborPct: Math.round((cost / sales) * 1000) / 10, overTarget: cost > target };
  });
  const sum = (key: "shifts" | "open" | "hours" | "cost" | "sales") => outlets.reduce((n, o) => n + o[key], 0);
  const totals = { shifts: sum("shifts"), open: sum("open"), hours: sum("hours"), cost: sum("cost"), sales: sum("sales"), laborPct: Math.round((sum("cost") / sum("sales")) * 1000) / 10, staff: new Set(shifts.flatMap((s) => s.person ?? [])).size };
  const gaps = shifts.filter((s) => !s.person).map((s) => `${s.outlet}: ${shiftText(s)}, ${ROLES[s.role]}`);
  const target = costs.staff.mode === "pct" ? `${costs.staff.value}% of sales` : `${usd(costs.staff.value)} a month per store`;
  const label = weekLabel(monday);

  return {
    weekStart: dates[0],
    weekLabel: label,
    target,
    totals,
    outlets,
    shifts,
    people,
    problems,
    busy,
    /** For the AI step: the whole schedule is too long to read. */
    summary: { week: label, totals, laborTarget: target, outlets, openShifts: gaps.slice(0, 20), busyDays: busy.map((b) => b.text), staffSheetProblems: problems.slice(0, 5) },
    fmt: {
      week: label,
      filled: totals.open ? `${totals.shifts - totals.open} of ${totals.shifts} shifts filled` : `All ${totals.shifts} shifts filled`,
      staff: `${totals.staff} people, ${totals.hours.toLocaleString("en-US")} hours`,
      labor: `${usd(totals.cost)} (${totals.laborPct}% of expected sales, target ${target})`,
      gaps: (gaps.length ? `\n⚠️ Nobody can take these:\n${gaps.slice(0, 8).map((g) => `• ${g}`).join("\n")}${gaps.length > 8 ? `\n…and ${gaps.length - 8} more` : ""}\n` : "") + (problems.length ? `\n⚠️ Staff sheet, ${problems.length} row${problems.length > 1 ? "s" : ""} not read: ${problems[0]}\n` : ""),
      busy: busy.length ? `\n📈 Busy and quiet days:\n${busy.slice(0, 5).map((b) => `• ${b.text}`).join("\n")}${busy.length > 5 ? `\n…and ${busy.length - 5} more` : ""}\n` : "",
      managers: k.managers.map((m) => `${m.name}: ${outlets.filter((o) => o.manager === m.name).length} outlets, ${outlets.filter((o) => o.manager === m.name).reduce((n, o) => n + o.open, 0) || "no"} open shifts`).join("\n"),
    },
  };
}
export type Schedule = ReturnType<typeof buildSchedule>;

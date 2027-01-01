// The weeks the Staff schedule dashboard and its chat can show: the schedules the agent built, and past weeks from the
// "Past shifts" Google Sheet. Server only.

import { parseTime, ROLE_IDS, ROLES, type Knowledge } from "../knowledge";
import { DAY, isoDay, weekLabel } from "../time";
import { workedHours } from "./clockins";
import { getCosts, type Costs } from "./costs";
import { askedFor, latesOn, toInvite, type LateSeen, type SavedWeek } from "./cover";
import { dayFor } from "./data";
import { db } from "./db";
import type { ConnectionRow } from "./engine";
import { currentOrg } from "./org";
import { onTelegramNow, readStore } from "./invites";
import { getKnowledge } from "./knowledge";
import { hoursOf, mondayOf, type Shift } from "./schedule";
import { localDay } from "./phrases";
import { fetchSheetRows, toIsoDay } from "./sheets";

/** `why`: a past absence. `covered`: someone else worked it. `asked`: who has been asked to take it and hasn't replied. */
export type SeenShift = Shift & { why?: "Sick" | "No-show"; covered?: boolean; asked?: string };
/** `lates`: today's late arrivals (the late-arrival ladder), for the board of who's in. */
export type WeekView = Pick<SavedWeek, "weekStart" | "weekLabel" | "target" | "outlets" | "problems" | "busy"> & { shifts: SeenShift[]; past: boolean; lates?: LateSeen[]; today?: string };
export type ScheduleView = { weeks: { start: string; label: string }[]; week: WeekView | null; hours: { planned: number; worked: number } | null; toInvite: string[] };

type Row = Record<string, string>;
const FRESH = 5 * 60_000;
const g = globalThis as unknown as { __moncafePast?: Map<string, { at: number; weeks: Promise<Map<string, Row[]>> }> };

async function readPast(): Promise<Map<string, Row[]>> {
  const sheets = await db.select<ConnectionRow>("mc_connections", { piece: "eq.google-sheets", order: "created_at.desc" });
  const c = sheets.find((x) => /past shifts|shift history/i.test(x.name));
  const weeks = new Map<string, Row[]>();
  for (const r of c ? await fetchSheetRows(String(c.meta.sheetUrl)) : []) {
    const date = toIsoDay(r.Date);
    if (!date) continue;
    const w = mondayOf(date);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w)!.push({ ...r, Date: date });
  }
  return weeks;
}

/** The sheet's rows by week. The dashboard asks every few seconds, so it's kept for a few minutes. */
export function pastRows() {
  const all = (g.__moncafePast ??= new Map());
  const org = currentOrg().id;
  const kept = all.get(org);
  if (kept && Date.now() - kept.at <= FRESH) return kept.weeks;
  const weeks = readPast().catch((e) => {
    console.warn("[moncafe] past shifts not read:", e instanceof Error ? e.message : e);
    return new Map<string, Row[]>();
  });
  all.set(org, { at: Date.now(), weeks });
  return weeks;
}

export function pastWeek(start: string, rows: Row[], k: Knowledge, costs: Costs): WeekView {
  const change = parseTime(k.shifts.changeover) ?? 14 * 60;
  const key = (r: Row, name: string) => [r.Date, r.Outlet, r.From, name].join("|");
  const covered = new Set(rows.filter((r) => r["What happened"] === "Covered").map((r) => key(r, r["Covered for"])));
  const shifts = rows.flatMap((r): SeenShift[] => {
    const role = ROLE_IDS.find((id) => ROLES[id] === r.Role);
    const from = parseTime(r.From);
    const to = parseTime(r.To);
    const what = r["What happened"];
    if (!role || from === null || to === null || what === "Said no to cover") return [];
    const s: SeenShift = { date: r.Date, outlet: r.Outlet, part: from < change ? "morning" : "afternoon", role, start: from, end: to, person: r.Name };
    if (what === "Covered") return [{ ...s, coverFor: r["Covered for"] }];
    return [what === "Sick" || what === "No-show" ? { ...s, status: "out", why: what, covered: covered.has(key(r, r.Name)) } : s];
  });
  const monday = Date.parse(`${start}T00:00:00Z`);
  const outlets = k.outlets.map((o) => {
    const slots = shifts.filter((s) => s.outlet === o.name && !s.covered);
    const worked = slots.filter((s) => s.status !== "out");
    const sales = Array.from({ length: 7 }, (_, i) => dayFor(isoDay(monday + i * DAY), o.name).reduce((n, c) => n + c.gross, 0)).reduce((a, b) => a + b, 0);
    const cost = worked.reduce((n, s) => n + hoursOf(s) * k.pay[s.role], 0);
    const target = costs.staff.mode === "pct" ? (sales * costs.staff.value) / 100 : (costs.staff.value * 12) / 52;
    return { name: o.name, manager: k.managers.find((m) => m.id === o.managerId)?.name ?? "", shifts: slots.length, open: slots.length - worked.length, hours: Math.round(worked.reduce((n, s) => n + hoursOf(s), 0)), cost: Math.round(cost), sales: Math.round(sales), laborPct: Math.round((cost / sales) * 1000) / 10, overTarget: cost > target };
  });
  return { weekStart: start, weekLabel: weekLabel(monday), target: costs.staff.mode === "pct" ? `${costs.staff.value}% of sales` : `$${costs.staff.value.toLocaleString("en-US")} a month per store`, outlets, shifts, problems: [], busy: [], past: true };
}

/** A week, or the newest one. */
export async function scheduleView(start?: string | null, now = new Date()): Promise<ScheduleView> {
  const [store, past] = await Promise.all([readStore(), pastRows()]);
  const weeks = [...new Set([...Object.keys(store.weeks), ...past.keys()])].sort().reverse().map((w) => ({ start: w, label: weekLabel(Date.parse(`${w}T00:00:00Z`)) }));
  const id = weeks.find((w) => w.start === start)?.start ?? store.latest ?? weeks[0]?.start;
  const w = id ? store.weeks[id] : undefined;
  if (!w) {
    const rows = id ? past.get(id) : undefined;
    return { weeks, week: rows ? pastWeek(id!, rows, ...(await Promise.all([getKnowledge(), getCosts()]))) : null, hours: null, toInvite: [] };
  }
  const { weekStart, weekLabel: label, target, outlets, problems, busy } = w;
  return {
    weeks,
    week: { weekStart, weekLabel: label, target, outlets, problems, busy, past: false, shifts: w.shifts.map((s) => ({ ...s, asked: askedFor(store, weekStart, s) })), lates: latesOn(store, weekStart, localDay(now)), today: localDay(now) },
    hours: workedHours(w.shifts, now),
    toInvite: toInvite(store, weekStart, await onTelegramNow(store), now),
  };
}

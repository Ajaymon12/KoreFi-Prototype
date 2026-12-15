// Made-up POS clock-ins for the staff schedule, the same every time for the same day: one person a day doesn't turn up,
// everyone else is within a few minutes of their hours.

import { DEMO_STAFF } from "../demoStaff";
import { noise } from "./data";
import { hasDemoData } from "./org";
import { localDay } from "./phrases";
import { hoursOf, type Shift } from "./schedule";

/** When a shift starts, in the server's time (Mon' Cafe's). */
export const startOf = (s: Pick<Shift, "date" | "start">) => {
  const [y, m, d] = s.date.split("-").map(Number);
  return new Date(y, m - 1, d, 0, s.start).getTime();
};

/** Each day's no-show: a Hyde Park barista (the demo's outlet), never one a bot plays. */
export function noShows(shifts: Shift[]): Shift[] {
  if (!hasDemoData()) return [];
  const played = new Set<string>(DEMO_STAFF.map((d) => d.name));
  return [...new Set(shifts.map((s) => s.date))].flatMap((date) =>
    shifts.filter((s) => s.date === date && s.outlet === "Hyde Park" && s.role === "barista" && s.person && !played.has(s.person)).sort((a, b) => noise(`${date}|${a.person}|noshow`) - noise(`${date}|${b.person}|noshow`)).slice(0, 1),
  );
}

/** Planned and worked hours of the shifts that have finished; null before the first one has, and without clock-ins. */
export function workedHours(shifts: Shift[], now = new Date()): { planned: number; worked: number } | null {
  if (!hasDemoData()) return null;
  const today = localDay(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const done = shifts.filter((s) => s.date < today || (s.date === today && s.end <= minute));
  if (!done.length) return null;
  const sum = (list: Shift[], f: (s: Shift) => number) => Math.round(list.reduce((n, s) => n + f(s), 0));
  return { planned: sum(done, hoursOf), worked: sum(done.filter((s) => s.person && s.status !== "out"), (s) => hoursOf(s) + (noise(`${s.date}|${s.person}|clock`) - 0.45) * 0.4) };
}

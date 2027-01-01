// When a supplier can bring an order (My restaurant → Suppliers). Shared by the server, the phone app and the settings page.
import { DAY, isoDay, zoned } from "./time";

/** `days`: the weekdays they deliver, 0 = Sunday. Empty: any day. `notice`: how many days before the delivery the order must be in. */
export type Delivery = { days: number[]; notice: number };
/** Until somebody saves the real ones: two days after ordering, any day. */
export const DEFAULT_DELIVERY: Delivery = { days: [], notice: 2 };
export const MAX_NOTICE = 14;
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => isoDay(utc(day) + n * DAY);
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY);
/** The calendar day in `tz`, as 2026-12-28. */
export function dayAt(at: Date, tz: string): string {
  const z = zoned(at, tz);
  return isoDay(Date.UTC(z.year, z.month - 1, z.day));
}
/** The day an order placed on `day` arrives. */
export function arrivesOn(d: Delivery, day: string): string {
  let on = addDays(day, d.notice);
  for (let i = 0; i < 7 && d.days.length && !d.days.includes(new Date(utc(on)).getUTCDay()); i++) on = addDays(on, 1);
  return on;
}
/** "Wed, Dec 30" */
export const dayText = (day: string) => new Date(utc(day)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
/** "Delivers Tue and Fri, ordered at least 1 day before". */
export function deliveryText(d: Delivery): string {
  const names = [1, 2, 3, 4, 5, 6, 0].filter((x) => d.days.includes(x)).map((x) => WEEKDAYS[x]);
  const n = `${d.notice} ${d.notice === 1 ? "day" : "days"}`;
  if (!names.length || names.length === 7) return d.notice ? `Delivers any day, ${n} after ordering` : "Delivers any day, the same day it’s ordered";
  return `Delivers ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}, ${d.notice ? `ordered at least ${n} before` : "also when ordered that day"}`;
}
/** What was sent, checked. null: it can't be used. */
export function deliveryIn(x: unknown): Delivery | null {
  const d = x as Partial<Delivery> | null | undefined;
  if (!Array.isArray(d?.days) || !d.days.every((n) => Number.isInteger(n) && n >= 0 && n <= 6)) return null;
  if (!Number.isInteger(d.notice) || d.notice! < 0 || d.notice! > MAX_NOTICE) return null;
  return { days: [...new Set(d.days)].sort(), notice: d.notice! };
}

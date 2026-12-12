// Mon' Cafe lives in the present. The demo's report timeline ends in September 2026 (lib/finance/books → LATEST), so
// Mon' Cafe's chargebacks are the same generated rows moved forward in time: its last closed week becomes last
// Monday–Sunday, and every date moves with it. Shared by the engine (server/data) and the Chargebacks dashboard
// (lib/mvp3/dashboards, ChargebackTransactions), so a Telegram message and the dashboard name the same weeks.

export const DAY = 86_400_000;

/** Midnight UTC of the Monday that starts last week (the last full Monday–Sunday before today). */
export function lastWeekMonday(now = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (new Date(today).getUTCDay() + 6) % 7; // Monday = 0
  return today - (dow + 7) * DAY;
}

/** How far to move the demo's last closed week (`lastStart`) so it lands on last week. */
export const shiftFor = (lastStart: Date, now = new Date()) => lastWeekMonday(now) - lastStart.getTime();

const mon = (d: Date) => d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
/** "Nov 23–29" · "Nov 30–Dec 6": the week starting at `startMs` (UTC). */
export function weekLabel(startMs: number): string {
  const s = new Date(startMs);
  const e = new Date(startMs + 6 * DAY);
  return s.getUTCMonth() === e.getUTCMonth() ? `${mon(s)} ${s.getUTCDate()}–${e.getUTCDate()}` : `${mon(s)} ${s.getUTCDate()}–${mon(e)} ${e.getUTCDate()}`;
}

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const shiftIso = (iso: string | undefined, by: number) => (iso ? isoDay(Date.parse(`${iso}T00:00:00Z`) + by) : iso);

/** The previous calendar month (UTC): [first day, last day] as ISO dates, and its name ("November 2026"). */
export function lastMonth(now = new Date()) {
  const first = Date.UTC(now.getFullYear(), now.getMonth() - 1, 1);
  const last = Date.UTC(now.getFullYear(), now.getMonth(), 0);
  return { from: isoDay(first), to: isoDay(last), name: new Date(first).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) };
}

// ───────── The restaurant's time zone ─────────
// Schedules ("every Monday at 8 AM") mean 8 AM where the restaurant is, not on the server's clock: a hosted server
// runs in UTC. Settings → Restaurant holds it (Knowledge.timezone).

export const DEFAULT_TZ = "America/Chicago";
export const TIMEZONES = [
  { value: "America/New_York", label: "Eastern (New York)" },
  { value: "America/Chicago", label: "Central (Chicago)" },
  { value: "America/Denver", label: "Mountain (Denver)" },
  { value: "America/Phoenix", label: "Arizona (Phoenix)" },
  { value: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { value: "America/Anchorage", label: "Alaska (Anchorage)" },
  { value: "Pacific/Honolulu", label: "Hawaii (Honolulu)" },
  { value: "Europe/London", label: "UK (London)" },
  { value: "Asia/Kolkata", label: "India (Kolkata)" },
] as const;

export const validTz = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export const tzOr = (tz: unknown) => (validTz(tz) ? tz : DEFAULT_TZ);

/** "Chicago time" */
export const tzName = (tz: unknown) => `${tzOr(tz).split("/").pop()!.replace(/_/g, " ")} time`;

/** The wall clock in `tz` at `at`: year, month (1–12), day, weekday (0 = Sunday), hour, minute. */
export function zoned(at: Date, tz: unknown) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tzOr(tz), hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "numeric" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { year: +parts.year, month: +parts.month, day: +parts.day, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday), hour: +parts.hour, minute: +parts.minute };
}

/** The moment it is `hour:minute` on that calendar day in `tz` (daylight saving included). */
export function atZoned(year: number, month: number, day: number, hour: number, minute: number, tz: unknown): number {
  const want = Date.UTC(year, month - 1, day, hour, minute);
  let t = want;
  // Two passes settle the zone's offset on that day, even across a daylight-saving change.
  for (let i = 0; i < 2; i++) {
    const z = zoned(new Date(t), tz);
    t += want - Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute);
  }
  return t;
}

/** Whether a daily / weekly / monthly schedule runs on that calendar day (the 31st in a 30-day month runs on the 30th). */
function runsOn(op: string, input: Record<string, unknown>, day: ReturnType<typeof zoned>) {
  if (op === "every_week") return day.weekday === Number(input.day_of_the_week ?? 4);
  if (op === "every_month") {
    const last = new Date(Date.UTC(day.year, day.month, 0)).getUTCDate();
    return day.day === Math.min(Math.max(1, Number(input.day_of_the_month) || 1), last);
  }
  return op === "every_day";
}

/** The latest time a daily / weekly / monthly schedule was due, at or before `now` (looks back 31 days). */
export function lastDue(op: string, input: Record<string, unknown>, now: Date, tz: string): number | null {
  for (let back = 0; back <= 31; back++) {
    const day = zoned(new Date(now.getTime() - back * DAY), tz);
    if (!runsOn(op, input, day)) continue;
    const t = atZoned(day.year, day.month, day.day, Number(input.hour) || 0, Number(input.minute) || 0, tz);
    if (t <= now.getTime()) return t;
  }
  return null;
}

/** The next time a daily / weekly / monthly schedule is due, after `now` (looks ahead 31 days). */
export function nextDue(op: string, input: Record<string, unknown>, now: Date, tz: string): number | null {
  for (let ahead = 0; ahead <= 31; ahead++) {
    const day = zoned(new Date(now.getTime() + ahead * DAY), tz);
    if (!runsOn(op, input, day)) continue;
    const t = atZoned(day.year, day.month, day.day, Number(input.hour) || 0, Number(input.minute) || 0, tz);
    if (t > now.getTime()) return t;
  }
  return null;
}

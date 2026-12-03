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

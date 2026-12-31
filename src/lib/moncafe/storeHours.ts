// An outlet's hours day by day, for restaurants that open late on some days or close after midnight. The two older
// fields (weekdays, weekends) stay filled whenever they can say the same, because setup and the agents read them.
import { parseHours, parseTime, timeText, type OutletInfo } from "./knowledge";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const CLOSED = "Closed";
export const ALL_DAY = "Open 24 hours";

/** One day as typed → as saved: "8am - 3am" → "8 AM–3 AM" (closing after midnight is fine). "" is not set; null can't be read. */
export function parseDay(text: string): string | null {
  const t = text.trim().replace(/\bmidnight\b/gi, "12 AM").replace(/\bnoon\b/gi, "12 PM");
  if (!t) return "";
  if (/^closed$/i.test(t)) return CLOSED;
  if (/^(open )?24 ?(hours|hrs|h)$/i.test(t)) return ALL_DAY;
  const parts = t.split(/\s*(?:–|—|-|\bto\b)\s*/i);
  if (parts.length !== 2) return null;
  const [from, to] = parts.map(parseTime);
  if (from === null || to === null) return null;
  return from % 1440 === to % 1440 ? ALL_DAY : `${timeText(from)}–${timeText(to)}`;
}

type Hours = Pick<OutletInfo, "weekdays" | "weekends">;
/** Seven days, Monday first. */
export const daysOf = (o: Hours & Pick<OutletInfo, "days">): string[] => (o.days?.length === 7 ? o.days : DAYS.map((_, i) => (i < 5 ? o.weekdays : o.weekends)));

/** The two older fields: only filled when every one of their days is the same and closes before midnight. */
export function shortHours(days: string[]): Hours {
  const one = (l: string[]) => (l.every((d) => d === l[0]) && parseHours(l[0]) ? l[0] : "");
  return { weekdays: one(days.slice(0, 5)), weekends: one(days.slice(5)) };
}

/** The outlet with new weekday or weekend hours. Days whose hours didn't change keep what was saved for them. */
export function withHours(o: OutletInfo, { weekdays, weekends }: Hours): OutletInfo {
  const days = o.days?.map((d, i) => (i < 5 ? (weekdays !== o.weekdays ? weekdays : d) : weekends !== o.weekends ? weekends : d));
  return { ...o, weekdays, weekends, ...(days && { days }) };
}

/** "Every day 11 AM–9 PM" · "Mon–Sat 8 AM–3 AM, Sun 11 AM–11 PM". Days that aren't set are left out. */
export function hoursText(days: string[]): string {
  if (days[0] && days.every((d) => d === days[0])) return `Every day ${days[0]}`;
  const runs: { from: number; to: number; hours: string }[] = [];
  days.forEach((hours, i) => {
    const last = runs.at(-1);
    if (last && last.hours === hours) last.to = i;
    else runs.push({ from: i, to: i, hours });
  });
  const short = (i: number) => DAYS[i].slice(0, 3);
  return runs.filter((r) => r.hours).map((r) => `${short(r.from)}${r.to > r.from ? `–${short(r.to)}` : ""} ${r.hours}`).join(", ");
}

/** "3125550100" → "(312) 555-0100". Anything else stays as typed. */
export function phoneText(text: string): string {
  const d = text.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 && /^[\d\s().+-]+$/.test(text) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : text.trim();
}

const STATES: Record<string, string> = Object.fromEntries(
  "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC Washington DC|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming"
    .split("|")
    .map((s) => [s.slice(0, 2), s.slice(3)]),
);
export const stateName = (s: string) => STATES[s] ?? s;
/** "illinois" or "il" → "IL". */
export const stateCode = (s: string) => {
  const t = s.trim();
  return STATES[t.toUpperCase()] ? t.toUpperCase() : (Object.keys(STATES).find((k) => STATES[k].toLowerCase() === t.toLowerCase()) ?? t);
};

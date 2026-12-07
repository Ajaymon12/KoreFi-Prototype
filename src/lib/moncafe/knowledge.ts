// What KoreFi knows about Mon' Cafe (Settings). Shared by the page and the server, which hands it to every AI step
// (server/knowledge.ts) and builds the staff schedule from it (server/schedule.ts).

export const NOTES = {
  about: "About",
  menu: "Menu",
  suppliers: "Suppliers",
} as const;
export type NoteKey = keyof typeof NOTES;

/** `name` is the outlet's name in the sales reports, so it isn't editable. Hours read like "6:30 AM–7 PM". */
export type OutletInfo = { name: string; weekdays: string; weekends: string; managerId: string };
export type Manager = { id: string; name: string; works: string };

export const ROLES = { lead: "Shift lead", barista: "Barista", kitchen: "Kitchen" } as const;
export type RoleId = keyof typeof ROLES;
export const ROLE_IDS = Object.keys(ROLES) as RoleId[];

/** Each day has two shifts: open to the changeover, and the changeover to close. */
export const SHIFTS = {
  weekdayMorning: "Weekday, open to changeover",
  weekdayAfternoon: "Weekday, changeover to close",
  weekendMorning: "Weekend, open to changeover",
  weekendAfternoon: "Weekend, changeover to close",
} as const;
export type ShiftKey = keyof typeof SHIFTS;
export const SHIFT_KEYS = Object.keys(SHIFTS) as ShiftKey[];

export type ShiftNeeds = { changeover: string; needs: Record<ShiftKey, Record<RoleId, number>> };
/** Dollars an hour. */
export type Pay = Record<RoleId, number>;

/** The rules a schedule must keep. */
export const LIMITS = {
  maxHours: { label: "Most hours a week", min: 1, max: 80 },
  maxDays: { label: "Most days a week", min: 1, max: 7 },
  minRest: { label: "Hours off between shifts", min: 0, max: 24 },
  breakAfter: { label: "Meal break on shifts of (hours)", min: 1, max: 12 },
  breakMinutes: { label: "Meal break (minutes)", min: 0, max: 90 },
} as const;
export type LimitKey = keyof typeof LIMITS;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];
export type Limits = Record<LimitKey, number>;

export type Knowledge = Record<NoteKey, string> & { outlets: OutletInfo[]; managers: Manager[]; shifts: ShiftNeeds; pay: Pay; limits: Limits };

/** Per note. Every AI step carries the whole text, so it stays short. */
export const NOTE_MAX = 3000;
export const FIELD_MAX = 80;

// ───────── Times ─────────

/** "6:30 AM" · "2pm" · "14:00" → minutes after midnight; null if it isn't a time. */
export function parseTime(text: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?(?:m\.?)?\s*$/i.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59 || (m[3] ? h < 1 || h > 12 : h > 24 || !m[2])) return null;
  return (m[3] ? (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0) : h) * 60 + min;
}

/** "6:30 AM–7 PM" → [390, 1140]; null if it can't be read. */
export function parseHours(text: string): [number, number] | null {
  const [a, b, ...more] = text.split(/\s*(?:–|—|-|\bto\b)\s*/i);
  const from = parseTime(a ?? "");
  const to = parseTime(b ?? "");
  return from === null || to === null || more.length || to <= from ? null : [from, to];
}

/** 390 → "6:30 AM" */
export function timeText(min: number): string {
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}${min % 60 ? `:${String(min % 60).padStart(2, "0")}` : ""} ${h % 24 < 12 ? "AM" : "PM"}`;
}

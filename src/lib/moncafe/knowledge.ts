// What KoreFi knows about Mon' Cafe (My restaurant). Shared by the page and the server, which hands it to every AI step
// (server/knowledge.ts) and builds the staff schedule from it (server/schedule.ts).

export const NOTES = {
  about: "About",
  menu: "Menu",
  suppliers: "Suppliers",
  // What the Ordering agent (Auto ordering) orders: one supplier a line, named as in Suppliers, then each item and its usual amount.
  orderList: "Order list",
  // The Inventory agent (lib/moncafe/inventory reads these): what's counted, what each menu item uses, and big orders coming up.
  stockItems: "Stock items",
  usage: "What each menu item uses",
  bigOrders: "Big orders",
  // The staff guide: what a "how do we do this" question is answered from. Checklists are one task a line.
  recipes: "Recipes",
  howTo: "How-tos",
  opening: "Opening checklist",
  upkeep: "Monthly upkeep",
  // The manager's judgment about their people, used when picking who to ask to cover. Never shown to staff or used in
  // their answers (server/knowledge asText leaves it out).
  team: "Notes on your team",
} as const;
/** Notes that are only for picking cover, never part of what the AI knows when it answers anyone. */
export const PRIVATE_NOTES: NoteKey[] = ["team"];
export type NoteKey = keyof typeof NOTES;

/** `name` is the outlet's name in the sales reports, so it isn't editable. Hours read like "6:30 AM–7 PM". */
export type OutletInfo = {
  name: string;
  weekdays: string;
  weekends: string;
  managerId: string;
  /** Monday to Sunday, when they differ or close after midnight (lib/moncafe/storeHours). */
  days?: string[];
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  /** Only when it isn't the restaurant's own. */
  timezone?: string;
  /** What the delivery apps' payout reports are shown under. */
  reportName?: string;
};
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
  remindBefore: { label: "Shift reminder (hours before, 0 is off)", min: 0, max: 12 },
  breakPremiumHours: { label: "Missed meal break costs (hours of pay, 0 is no cost)", min: 0, max: 4 },
} as const;
export type LimitKey = keyof typeof LIMITS;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];
export type Limits = Record<LimitKey, number>;

/**
 * The app a restaurant schedules staff in. Customers differ (7shifts, Homebase, …); none has a live connection yet, so
 * the agents read a file, a Google Sheet or the KoreFi schedule instead, and say so. `api`: what its API needs.
 */
export const SCHEDULING_APPS = [
  { id: "7shifts", name: "7shifts", api: "an API access token (Company Settings → Developer Tools; shifts need 7shifts' The Works plan)", export: "its employee and schedule export (CSV or Excel)" },
  // Only 7shifts' API was looked into; the others say just what's known.
  { id: "homebase", name: "Homebase", api: "an API connection, not built yet", export: "its staff and schedule export (CSV or Excel)" },
  { id: "wheniwork", name: "When I Work", api: "an API connection, not built yet", export: "its staff and schedule export (CSV or Excel)" },
  { id: "deputy", name: "Deputy", api: "an API connection, not built yet", export: "its staff and schedule export (CSV or Excel)" },
  { id: "sling", name: "Sling", api: "an API connection, not built yet", export: "its staff and schedule export (CSV or Excel)" },
  { id: "none", name: "No scheduling app", api: "", export: "" },
] as const;
export type SchedulingAppId = (typeof SCHEDULING_APPS)[number]["id"];
export const appOf = (id: unknown) => SCHEDULING_APPS.find((a) => a.id === id);
/** "7shifts", or "your scheduling app" when it isn't known (or there's none). */
export const appName = (id: unknown) => (appOf(id) && id !== "none" ? appOf(id)!.name : "your scheduling app");

/** How the owner likes their answers ("lead with net sales"). What's about the restaurant belongs in the rest of the
 *  knowledge, which the agents run on, never here. `chat`: said in the chat; `owner`: typed in Settings. ISO times. */
export type Preference = { id: string; text: string; source: "chat" | "owner"; at: string; editedAt?: string };
export const PREFERENCE_MAX = 200;
/** Every chat carries all of them, so the list stays short. */
export const PREFERENCES_MAX = 40;
/** One change at a time, so a settings page opened earlier can't wipe what the chat has saved since. */
export type PreferenceChange = { preference: { id?: string; text: string } } | { forget: string } | { restore: Preference };

export type Knowledge = Record<NoteKey, string> & { preferences: Preference[]; /** Tell the owner when a run fails. */ alertOnFailure: boolean; outlets: OutletInfo[]; managers: Manager[]; shifts: ShiftNeeds; pay: Pay; limits: Limits; /** "": not asked yet. */ schedulingApp: SchedulingAppId | ""; /** IANA zone, e.g. America/Chicago: when schedules fire. */ timezone: string; /** The schedule's follow-up messages switched off (FOLLOW_UPS); missing = on. */ followUps: Partial<Record<FollowUpKey, boolean>> };

/** Follow-up messages the Schedule agent sends by itself once the week is out, each one the owner can switch off
 *  (Workflow canvas → after the schedule). Finding cover, swaps and days off answer someone's request, so they stay on. */
export const FOLLOW_UPS = {
  invite_reminders: "Reminders to staff who haven't answered their invite",
  heads_up: "A heads-up before each shift",
  opening_checklist: "The opening checklist and its report to the manager",
  late_ladder: "Late arrivals: text, call, then cover",
  meal_break: "Meal break reminders",
  staff_answers: "Answers to staff questions from the Staff guide",
  upkeep: "Monthly upkeep reminders",
} as const;
export type FollowUpKey = keyof typeof FOLLOW_UPS;
export const followUpOn = (k: Pick<Knowledge, "followUps"> | undefined, key: FollowUpKey) => k?.followUps?.[key] !== false;

/** Per note. Every AI step carries the whole text, so it stays short. */
export const NOTE_MAX = 3000;
/** These hold a whole recipe book or staff handbook. */
export const noteMax = (n: NoteKey) => (n === "recipes" || n === "howTo" ? 20_000 : n === "menu" ? 6000 : NOTE_MAX);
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

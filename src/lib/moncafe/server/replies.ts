// Reads what a staff member wrote back about their shifts ("I can't do Tuesday, but Thursday morning is fine") into
// facts the Schedule agent can act on: which shifts they can't work, why, and when else they're free.
// The AI reads it; if it's off or busy, a plain word match still catches "no", the weekdays and "any other shift".
// Server only.

import { ask } from "./ai";

/** `cant`: the dates (YYYY-MM-DD) of the shifts they can't work; empty with "no" means all the ones asked about. */
/** `free`: when else they could work. `any`: any other shift; `from`/`to`: minutes after midnight, if they gave hours. */
export type Free = { any: boolean; dates: string[]; from?: number; to?: number };
export type Reading = { intent: "yes" | "no" | "partial" | "other"; cant: string[]; reason?: string; free?: Free };

/** What the staff member was asked, so "Tuesday" means one of these shifts. */
export type ReplyContext = { today: string; shifts: { date: string; text: string; status: string }[]; cover?: string };

const INSTRUCTIONS =
  "You read a restaurant employee's reply about their work shifts. Reply with one JSON object and nothing else:\n" +
  '{"intent": "yes" | "no" | "partial" | "other", "cant": ["YYYY-MM-DD"], "reason"?: string, "free"?: {"any": boolean, "dates": ["YYYY-MM-DD"], "from"?: "HH:MM", "to"?: "HH:MM"}}\n' +
  "intent: yes = they can work what they were asked about; no = they can't work any of it; partial = they can't work some of it; other = it isn't about their shifts (a question, chatter).\n" +
  "cant: the dates of the listed shifts they say they can't work. Match a weekday or date to the listed shifts. Empty when they can't work all of them, or when they can work all.\n" +
  "reason: why, in their own words, a few words, only if they said.\n" +
  "free: only if they say they could work some other time or shift. any = true for \"any other shift\" or \"I'm free\" with no day; dates = the days they name (listed shifts they can't work don't count); from/to = the hours they name (\"after 2pm\" = from 14:00, \"mornings\" = to 12:00, \"evenings\" = from 16:00).\n" +
  "Today's date is given: resolve \"Thursday\" to the next Thursday, \"tomorrow\" and so on. Never invent anything they didn't say.";

const minutes = (hhmm: unknown) => {
  const m = typeof hhmm === "string" ? /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim()) : null;
  return m && Number(m[1]) < 25 ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};
const isoDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

type Raw = { intent?: string; cant?: unknown; reason?: unknown; free?: { any?: unknown; dates?: unknown; from?: unknown; to?: unknown } | null };

/** The model's JSON, checked: anything unusable is dropped. */
export function toReading(raw: Raw): Reading {
  const intent = raw.intent === "yes" || raw.intent === "no" || raw.intent === "partial" ? raw.intent : "other";
  const dates = (v: unknown) => (Array.isArray(v) ? v.filter(isoDate) : []);
  const f = raw.free;
  const free: Free | undefined = f && typeof f === "object" ? { any: f.any === true, dates: dates(f.dates), from: minutes(f.from), to: minutes(f.to) } : undefined;
  return {
    intent,
    cant: dates(raw.cant),
    reason: typeof raw.reason === "string" && raw.reason.trim() ? raw.reason.trim().slice(0, 140) : undefined,
    free: free && (free.any || free.dates.length || free.from !== undefined || free.to !== undefined) ? free : undefined,
  };
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** Without the AI: "no", the weekdays before "but" are the shifts they can't work, the ones after it are when they're free. */
export function wordMatch(text: string, c: ReplyContext): Reading {
  const t = text.toLowerCase().replace(/[’‘]/g, "'");
  const no = /^(?:no|nope|nah|sorry)\b|\b(?:can't|cannot|won't be able|unable|not able|can not)\b/.test(t);
  const yes = !no && /^(?:yes|yeah|yep|yup|sure|ok|okay)\b|\bi can\b/.test(t);
  const [left, right = ""] = t.split(/\bbut\b|\bhowever\b|\bthough\b/);
  const datesIn = (part: string) => [...new Set(c.shifts.filter((s) => new RegExp(`\\b${DAYS[new Date(`${s.date}T00:00:00Z`).getUTCDay()]}`).test(part)).map((s) => s.date))];
  const cant = no ? datesIn(left) : [];
  const any = /\b(?:other|another|any|different)\b.*\b(?:shift|day|time)s?\b|\bfree\b|\bavailable\b/.test(right || (yes ? "" : t));
  const free = right ? { any: any && !datesIn(right).length, dates: datesIn(right) } : any && no ? { any: true, dates: [] } : undefined;
  const intent = no ? (cant.length && cant.length < c.shifts.filter((s) => s.status === "waiting").length ? "partial" : "no") : yes ? "yes" : "other";
  return { intent, cant, free: free && (free.any || free.dates.length) ? free : undefined };
}

export async function readReply(text: string, c: ReplyContext): Promise<Reading> {
  const prompt = `Today is ${c.today}.\n${c.cover ? `They were asked to cover: ${c.cover}\n` : ""}Their shifts:\n${c.shifts.map((s) => `- ${s.date}: ${s.text} (${s.status})`).join("\n") || "(none)"}\n\nTheir reply: ${text}`;
  try {
    const { text: out } = await ask({ instructions: INSTRUCTIONS, prompt });
    return toReading(JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as Raw);
  } catch {
    return wordMatch(text, c);
  }
}

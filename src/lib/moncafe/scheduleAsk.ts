// The staff schedule in KoreFi's chat: which messages are about it, and what the dashboard beside it shows.
import type { ScheduleFilter } from "./server/scheduleChat";

export const SCHEDULE_DASH = "dash-schedule";

/** A new chat's first message that's about the staff schedule. In the schedule's own chat, every message is. */
export const isScheduleAsk = (q: string) => /\b(shifts?|rota|staff schedule|no[- ]shows?|clock(?:ed)?[- ]?ins?|time off|day off)\b|\bwho(?:'s|’s| is| are| was| worked| works)\b.*\b(work|works|worked|working|off|sick|on)\b|\b(?:cover|swap)\s+(?:for\s+)?[A-Z]|\b(?:is|called in) sick\b|\bcan(?:'|’)?t work\b|\binvite (?:the )?staff\b/i.test(q);

/** The chat's view of the dashboard is kept as text (AgentsProvider's canvasView). */
export function scheduleFilter(view?: string | null): ScheduleFilter {
  try {
    return view?.startsWith("{") ? (JSON.parse(view) as ScheduleFilter) : {};
  } catch {
    return {};
  }
}

// ───────── When the schedule agent runs ─────────

/** When a flow's schedule trigger fires. day: 0 Sunday … 6 Saturday (as Activepieces' day_of_the_week). */
export type RunTime = { every: "week"; day: number; hour: number; minute: number } | { every: "day"; hour: number; minute: number };

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

/** "Every Monday, 9:00 AM" · "Daily, 7:30 AM", as pieces.triggerLabel writes it. */
export const runTimeLabel = (t: RunTime) => (t.every === "day" ? `Daily, ${clock(t.hour, t.minute)}` : `Every ${cap(WEEKDAYS[t.day])}, ${clock(t.hour, t.minute)}`);

/** The trigger's label back into a RunTime ("Every Thursday, 8:00 AM"). Null for any other trigger. */
export function parseRunTimeLabel(label?: string): RunTime | null {
  const m = label?.match(/^(?:Every (\w+)|Daily), (\d{1,2}):(\d{2}) (AM|PM)$/);
  if (!m) return null;
  const hour = (Number(m[2]) % 12) + (m[4] === "PM" ? 12 : 0);
  const minute = Number(m[3]);
  if (!m[1]) return { every: "day", hour, minute };
  const day = WEEKDAYS.indexOf(m[1].toLowerCase());
  return day < 0 ? null : { every: "week", day, hour, minute };
}

/** Words about shifts: "Hana can't work Thursday at 8 AM" is a shift, not when the agent runs. */
const SHIFT_WORDS = /\b(shifts?|cover|covers|sick|can'?t work|can’t work|swap|off|invite|works?|working|worked|clock(?:ed)?)\b/i;
/** Asking to change when the agent runs or sends: "run it every Monday at 9 AM", "send it at 7am instead", "daily at 6". */
const RUN_WORDS = /\b(run|runs|running|send|sends|sending|sent|post|arrive|come out|go out|build|builds|make|deliver|reschedule|schedule time|run time|(?:move|change|update|set|switch|push|bring) (?:it|this|that|the (?:run|time|day|schedule|agent))|instead)\b|^\s*(?:every|each|daily)\b/i;

/** The last match of any pattern: in "from 8 am to 9 am" or "from Thursday to Monday" the new one comes last. */
function lastOf(s: string, res: RegExp[]): RegExpMatchArray | null {
  let best: RegExpMatchArray | null = null;
  for (const re of res) for (const m of s.matchAll(new RegExp(re.source, "g"))) if (!best || m.index! > best.index!) best = m;
  return best;
}

/** "every Monday at 9 AM" → when to run, keeping what the request doesn't say from `current`.
 *  Null when the message isn't about when the agent runs. */
export function runTimeAsk(q: string, current: RunTime | null): RunTime | null {
  const s = q.toLowerCase();
  if (!RUN_WORDS.test(s) || SHIFT_WORDS.test(s)) return null;
  const dm = lastOf(s, [/\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?s?\b/]);
  const day = dm ? WEEKDAYS.findIndex((d) => d.startsWith(dm[1].slice(0, 3))) : -1;
  const daily = /\b(daily|every day|each day|every morning)\b/.test(s);
  const weekly = /\b(weekly|every week|once a week)\b/.test(s);
  const t = lastOf(s, [/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/, /\b(\d{1,2}):(\d{2})\b/, /\b(?:at|to|into|from)\s+(\d{1,2})\b(?![:.]?\d|\s*(?:%|people|staff|shifts?|am|pm|a\.m|p\.m))/]);
  const noon = /\bnoon\b/.test(s);
  if (day < 0 && !daily && !weekly && !t && !noon) return null;
  let hour = current?.hour ?? 8;
  let minute = current?.minute ?? 0;
  if (noon) [hour, minute] = [12, 0];
  else if (t) {
    const h = Number(t[1]);
    const ampm = t[3]?.[0];
    if (h > 23 || Number(t[2] ?? 0) > 59 || (ampm && (h < 1 || h > 12))) return null;
    hour = ampm ? (h % 12) + (ampm === "p" ? 12 : 0) : t[2] !== undefined ? h : h < 6 ? h + 12 : h; // "at 3" means 3 PM, "at 7" 7 AM
    minute = Number(t[2] ?? 0);
  }
  if (daily) return { every: "day", hour, minute };
  const keepDay = current?.every === "week" ? current.day : 4;
  return { every: "week", day: day >= 0 ? day : keepDay, hour, minute };
}

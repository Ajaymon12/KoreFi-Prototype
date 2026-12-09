// What managers and staff write to the Schedule agent in Telegram, read without AI so the answer is quick and always
// the same. Anything that doesn't match is null: it's for the other agents, or just people talking.

import { DAY, isoDay } from "../time";

export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const clean = (text: string) => text.trim().replace(/[’‘]/g, "'");

/** The day a message names ("tomorrow", "Tuesday": the next one), or null. */
export function dayIn(text: string, now: Date): string | null {
  const t = text.toLowerCase();
  const today = Date.parse(`${localDay(now)}T00:00:00Z`);
  if (/\b(today|tonight)\b/.test(t)) return isoDay(today);
  if (/\btomorrow\b/.test(t)) return isoDay(today + DAY);
  const named = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d.slice(0, 3)}(?:${d.slice(3)}|s|rs|nes|urs)?\\b`).test(t));
  return named < 0 ? null : isoDay(today + ((named - new Date(today).getUTCDay() + 7) % 7) * DAY);
}

// ───────── The manager ─────────

/** `stock`: the Ordering agent's stock check, now (server/ordering). */
export type ManagerSays = { do: "sick"; who: string; date: string } | { do: "swap"; who: string; date: string | null } | { do: "clock" } | { do: "time-off" } | { do: "checklist" } | { do: "stock" } | { do: "summary" } | { do: "late"; who: string | null };

const BEFORE_DAY = "(?=\\s+(?:off|out|on|today|tonight|tomorrow|this|next|sun|mon|tue|wed|thu|fri|sat)|[?.!]|$)";
const OFF = /^(.+?)(?:\s+is|'s|\s+has|\s+just)?\s+(?:(?:out|off|called(?: in)?|calling in)\s+)?(?:sick|ill|unwell|not coming(?: in)?|a no[- ]?show|can't (?:work|come(?: in)?|make it|be in)|cannot (?:work|come(?: in)?|make it)|won't be in|didn't show(?: up)?)\b/;
const COVER = new RegExp(`\\b(?:who can|find someone to|need someone to|get someone to)\\s+cover\\s+(?:for\\s+)?(.+?)(?:'s shift)?${BEFORE_DAY}`);
const SWAP = new RegExp(`^(?:please\\s+)?(?:swap|replace|take)\\s+(.+?)(?:'s shift)?${BEFORE_DAY}`);
const NOT_A_NAME = /^(i|we|you|he|she|they|it|who|what|how|when|why|which|someone|somebody|anyone|anybody|nobody|no one|everyone|that|this|the|a|an|my|our|to|all)\b/;

const nameIn = (text: string | undefined) => {
  const who = text?.replace(/^(?:hey|hi|hello|ok|so),?\s+/, "").trim();
  return !who || NOT_A_NAME.test(who) || who.split(/\s+/).length > 3 ? null : who;
};

export function parseManager(text: string, now: Date): ManagerSays | null {
  const t = clean(text).toLowerCase();
  if (/^(?:who|has|did|is|show|any)\b.*\bclock(?:ed|ing)?[- ]?ins?\b/.test(t) || /^clock[- ]?ins?\??$/.test(t)) return { do: "clock" };
  if (/^(?:any|who (?:needs|wants)|does anyone (?:need|want))\b.*\b(?:time|days?) off\b/.test(t)) return { do: "time-off" };
  if (/^(?:please\s+)?(?:send\s+)?(?:(?:the|today's)\s+)?opening(?:\s+checklists?)?(?:\s+now)?[.!?]?$/.test(t)) return { do: "checklist" };
  if (/^(?:please\s+)?(?:(?:send|do|run|start)\s+)?(?:(?:the|a|today's)\s+)?stock(?:\s+(?:check|count))?(?:\s+now)?[.!?]?$|^(?:check (?:the )?stock|order now)[.!?]?$/.test(t)) return { do: "stock" };
  if (/^(?:(?:send|show)\s+(?:me\s+)?)?(?:the\s+)?(?:invites?\s+)?summary[.!?]?$|^how did (?:the )?invites go\??$/.test(t)) return { do: "summary" };
  // The late-arrival ladder, for the demo: "Simulate late arrival", "simulate Leo late", "simulate a no-show for Tessa".
  const sim = /^simulate\s+(?:an?\s+)?(?:(.+?)\s+)?(?:late(?:\s+arrival)?|no[- ]?show|lateness)(?:\s+(?:for|by)\s+(.+?))?[.!?]?$/.exec(t);
  if (sim) return { do: "late", who: nameIn(sim[2] ?? sim[1]) || null };
  const swap = SWAP.exec(t);
  // "take Tessa off Wednesday", but not "take 5% off".
  const swapped = swap && (!t.includes("take ") || /\boff\b/.test(t)) ? nameIn(swap[1]) : null;
  if (swapped && !/\d/.test(swapped)) return { do: "swap", who: swapped, date: dayIn(t, now) };
  const who = nameIn((COVER.exec(t) ?? (t.includes("?") ? null : OFF.exec(t)))?.[1]);
  return who ? { do: "sick", who, date: dayIn(t, now) ?? localDay(now) } : null;
}

// ───────── Staff, in their group ─────────

export type StaffSays = { do: "join"; name: string } | { do: "day-off"; date: string | null } | { do: "cant"; date: string; sick: boolean } | { do: "swap"; date: string | null } | { do: "checklist"; missed: number[] } | { do: "ask"; text: string };

/** "done", "all done ✅", "done except 3 and 5", "not 4": the opening checklist. `missed`: the task numbers left. */
function checklistIn(low: string): number[] | null {
  const left = /\b(?:except|but not|not|skipped|missed|left)\s+((?:#?\d{1,2}\s*(?:,|and|&)?\s*)+)/.exec(low);
  if (!/^(?:all\s+)?(?:done|finished|completed?)\b/.test(low) && !(left && /^(?:not|skipped|missed)\b/.test(low))) return null;
  return left ? [...left[1].matchAll(/\d{1,2}/g)].map((x) => Number(x[0])) : [];
}
/** Sounds like a question about work: asked, or starting like one. Short chatter isn't. */
const QUESTION = /^(?:how|what|where|when|which|why|who|do|does|is|are|can|should|did|have)\b/;

export function parseStaff(text: string, now: Date): StaffSays | null {
  const t = clean(text);
  const low = t.toLowerCase();
  if (/\b(?:can|could|may) i (?:please )?(?:have|get|take)\b.*\boff\b/.test(low) || /\bi(?:'d like| need| want| would like)\b.*\b(?:day |time )?off\b/.test(low)) return { do: "day-off", date: dayIn(low, now) };
  const sick = /\bi(?:'m| am| feel|'m feeling)\s+(?:really |so |feeling )?(?:sick|ill|unwell)\b/.test(low);
  if (sick || /\bi (?:can't|cannot|won't be able to) (?:work|come|make|do)\b/.test(low) || /\bi won't be in\b/.test(low)) return { do: "cant", date: dayIn(low, now) ?? localDay(now), sick };
  // "Can someone take my Friday?": after "I can't", which tells the manager straight away.
  if (/\b(?:can|could|would) (?:someone|somebody|anyone|anybody) (?:please )?(?:take|cover|swap)\b.*\b(?:my|for me)\b/.test(low) || /\b(?:can|could) i (?:swap|trade|give away)\b/.test(low) || /\bi(?:'d like| need| want| would like) to (?:swap|trade|give away)\b/.test(low)) return { do: "swap", date: dayIn(low, now) };
  const name = /^(?:(?:[Hh]i|[Hh]ey|[Hh]ello),?\s+)?[Ii](?:'m| am)\s+(\p{Lu}[\p{L}'-]+\s+\p{Lu}[\p{L}'-]+)\s*[.!]?$/u.exec(t)?.[1];
  if (name) return { do: "join", name };
  const missed = checklistIn(low);
  if (missed) return { do: "checklist", missed };
  return t.length >= 8 && (t.endsWith("?") || QUESTION.test(low)) ? { do: "ask", text: t } : null;
}

// The manager's own judgment about their people ("Roy is my go-to closer", "don't ask Jasmine on Sundays"), written
// in My restaurant › Team and shifts › Notes on your team, applied when the agent picks who to ask to cover a shift.
// The schedule rules have already decided who *can* work it; the notes only change the order, or leave someone out,
// and every change carries the note it came from, so the manager sees why. Server only.

import { ask } from "./ai";

/** Someone who can cover, as the AI sees them. `ride`: dollars there and back; 0 at their own outlet. */
export type Candidate = { name: string; outlet: string; hours: number; shifts: number; ride: number; record: string };
/** `order`: everyone, best first. `why`: a short reason for each person a note is about. `skip`: who not to ask, and why. */
export type Judgment = { order: string[]; why: Record<string, string>; skip: Record<string, string> };

const INSTRUCTIONS =
  "You help a restaurant manager decide who to ask first to cover a shift. Everyone listed can already work it within the schedule rules, " +
  "and they're listed in the agent's own order (their own store first, then the cheapest ride, then the most reliable). " +
  "Use the manager's notes about their team to change that order, or to leave someone out when a note clearly says not to ask them for this shift. " +
  "Reply with one JSON object and nothing else:\n" +
  '{"order": [every name not left out, best first], "why": {name: reason}, "skip": {name: reason}}\n' +
  "why and skip: only for people a note is about, at most 12 words, in the manager's own terms, starting with what the note says (\"Your go-to closer\", \"Sundays are family day\"). " +
  "Where no note applies, keep the given order. Never invent a reason, judge anyone by sick days, or leave someone out without a note that says so.";

const clean = (v: unknown, names: string[]) =>
  Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([n, r]) => names.includes(n) && typeof r === "string" && r.trim()).map(([n, r]) => [n, (r as string).trim().slice(0, 100)]));

export async function judgeCover(notes: string, shift: string, people: Candidate[]): Promise<Judgment | null> {
  if (!notes.trim() || !people.length) return null;
  const names = people.map((p) => p.name);
  const prompt = `The manager's notes about their team:\n${notes.trim()}\n\nThe shift: ${shift}\n\nWho can cover it:\n${people.map((p, i) => `${i + 1}. ${p.name}, ${p.outlet}, ${p.shifts} shifts (${Math.round(p.hours)} h) that week${p.ride ? `, $${p.ride} ride there and back` : ""}${p.record ? `, ${p.record}` : ""}`).join("\n")}`;
  const { text } = await ask({ instructions: INSTRUCTIONS, prompt });
  const raw = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { order?: unknown; why?: unknown; skip?: unknown };
  const skip = clean(raw.skip, names);
  const order = Array.isArray(raw.order) ? [...new Set(raw.order.filter((n): n is string => typeof n === "string" && names.includes(n) && !(n in skip)))] : [];
  return { order, why: clean(raw.why, names), skip };
}

// AI insights on the Staff schedule dashboard and in its Telegram message. The facts and their wording come from here, so
// they're always right. The AI only puts the most useful first: when it worded them too, "often short on Fridays" became
// "Friday shift to fill". The workflow's Find Insights step and the dashboard both use this. Server only.

import { ROLES, type Knowledge } from "../knowledge";
import { ask } from "./ai";
import { getCosts } from "./costs";
import { coverOptions, saveWeek, type SavedWeek, type ShiftRef, type Store } from "./cover";
import { readStore } from "./invites";
import { getKnowledge } from "./knowledge";
import { localDay } from "./phrases";
import { dayText, hoursOf } from "./schedule";
import { pastRows, pastWeek, type SeenShift, type WeekView } from "./weeks";

/** `shift`: one to find cover for. Otherwise the outlet's shifts are what to look at. */
export type Insight = { id: string; outlet: string; title: string; text: string; shift?: ShiftRef; };

const missed = (s: SeenShift) => s.status === "out" && !s.covered;
const first = (n: string) => n.split(" ")[0];
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const refOf = (s: SeenShift): ShiftRef => ({ date: s.date, outlet: s.outlet, part: s.part, role: s.role, person: s.person });

/** Of the people who can take a shift within the rules, the one most likely to say yes. Nobody is suggested twice. */
function likeliest(store: Store, w: SavedWeek, shift: ShiftRef, knowledge: Knowledge, taken: Set<string>) {
  const options = coverOptions(store, w.weekStart, shift, { knowledge, bots: new Map() });
  const best = options.sort((a, b) => Number(taken.has(a.name)) - Number(taken.has(b.name)) || b.chance - a.chance)[0];
  if (best) taken.add(best.name);
  return best;
}

/** The week the agent built: shifts to fill, days an outlet is often short, and people with no hours left to cover. */
export function weekFacts(store: Store, w: SavedWeek, past: WeekView[], knowledge: Knowledge, today: string): Insight[] {
  const taken = new Set<string>();
  const gaps = w.shifts
    .filter((s) => (!s.person || s.status === "out") && s.date >= today && !w.shifts.some((x) => x.coverFor && x.coverFor === s.person && x.date === s.date && x.outlet === s.outlet && x.start === s.start))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
    .map((s): Insight => {
      const to = likeliest(store, w, refOf(s), knowledge, taken);
      const which = `${s.person ? `${first(s.person)}'s` : "the open"} shift on ${dayText(s.date)}`;
      return {
        id: `gap|${s.outlet}|${s.date}|${s.start}|${s.person}`,
        outlet: s.outlet,
        title: to ? `${to.name} could take ${which}` : `Nobody can take ${which}`,
        text: to ? `${[to.outlet !== s.outlet && `From ${to.outlet}`, to.said ? `${to.said} when asked to cover` : `${to.hours} hours this week`].filter(Boolean).join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : `${s.outlet} has no ${ROLES[s.role].toLowerCase()} free within your rules.`,
        shift: refOf(s),
      };
    });

  const days = [...new Set(w.shifts.map((s) => s.date))].filter((d) => d >= today).sort();
  const short = w.outlets
    .flatMap((o) =>
      days.map((date) => {
        const lost = past.map((p) => p.shifts.filter((s) => s.outlet === o.name && weekday(s.date) === weekday(date) && missed(s)));
        return { outlet: o.name, date, times: lost.filter((x) => x.length).length, role: lost.flat()[0]?.role };
      }),
    )
    // Half the weeks or more, with enough weeks for it to mean something.
    .filter((x) => past.length >= 4 && x.times * 2 >= past.length)
    .sort((a, b) => b.times - a.times)
    .map((x): Insight => {
      const s = w.shifts.find((y) => y.outlet === x.outlet && y.date === x.date && y.role === x.role && y.person);
      const spare = s && likeliest(store, w, refOf(s), knowledge, taken);
      return {
        id: `short|${x.outlet}|${x.date}`,
        outlet: x.outlet,
        title: `${x.outlet} is often short on ${weekday(x.date)}s`,
        text: `It happened in ${x.times} of the last ${past.length} weeks.${spare ? ` ${spare.name} is free on ${dayText(x.date)} as a backup.` : ""}`,
      };
    });

  const full = w.people.flatMap((p): Insight[] => {
    const mine = w.shifts.filter((s) => s.person === p.name && s.status !== "out");
    const extra = mine.filter((s) => s.coverFor).length;
    const hours = mine.reduce((n, s) => n + hoursOf(s), 0);
    const max = Math.min(p.maxHours, knowledge.limits.maxHours);
    if (!extra || hours < max * 0.9) return [];
    return [{ id: `full|${p.name}`, outlet: mine[0].outlet, title: `${p.name} has almost no hours left`, text: `Planned for ${hours} of ${max} hours, with ${extra} extra ${extra === 1 ? "shift" : "shifts"}. Ask someone else next.` }];
  });
  // The most pressing of each kind first.
  return [...gaps.slice(0, 1), ...short.slice(0, 1), ...full.slice(0, 1), ...gaps.slice(1, 5), ...short.slice(1, 4), ...full.slice(1, 3)];
}

/** A week that's over, against the other past weeks. */
export function pastFacts(w: WeekView, others: WeekView[]): Insight[] {
  return w.outlets
    .flatMap((o) => {
      const lost = (x: WeekView) => x.shifts.filter((s) => s.outlet === o.name && missed(s)).length;
      const now = lost(w);
      const usual = others.reduce((n, x) => n + lost(x), 0) / (others.length || 1);
      const out = w.shifts.filter((s) => s.outlet === o.name && s.status === "out");
      const saved = out.filter((s) => s.covered).length;
      const facts: (Insight & { size: number })[] = [];
      if (others.length >= 3 && now >= 2 && now > usual * 1.5) facts.push({ size: now - usual + 10, id: `more|${o.name}`, outlet: o.name, title: `${o.name} was short more than usual`, text: `${now} shifts weren't covered. A usual week has about ${Math.round(usual * 10) / 10}.` });
      if (out.length >= 2 && saved === out.length) facts.push({ size: saved, id: `saved|${o.name}`, outlet: o.name, title: `${o.name} covered every absence`, text: `Teammates took all ${saved} shifts that needed someone.` });
      return facts;
    })
    .sort((a, b) => b.size - a.size)
    .slice(0, 6)
    .map((f): Insight => ({ id: f.id, outlet: f.outlet, title: f.title, text: f.text }));
}

const INSTRUCTIONS =
  "You get facts about a restaurant's staff schedule. Put them in the order a busy owner should read them, most useful first. Mix the kinds: a shift to fill, then a risk, then the rest.\n" +
  'Reply with one JSON array of their ids and nothing else: ["id", "id"].';

const g = globalThis as unknown as { __moncafeInsights?: Map<string, Promise<Insight[]>> };

const inOrder = (facts: Insight[], ids: string[], unknown: "first" | "last") => {
  const at = (f: Insight) => (ids.includes(f.id) ? ids.indexOf(f.id) : unknown === "first" ? -1 : ids.length);
  return [...facts].sort((a, b) => at(a) - at(b));
};

async function askOrder(facts: Insight[]): Promise<Insight[]> {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("took too long")), 12_000));
  const { text } = await Promise.race([ask({ instructions: INSTRUCTIONS, prompt: JSON.stringify(facts.map(({ id, title, text: t }) => ({ id, title, text: t }))) }), late]);
  return inOrder(facts, JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)) as string[], "last");
}

/** `saved`: the order the workflow's run chose, so Telegram and the dashboard agree. What has come up since goes first. */
async function ordered(facts: Insight[], saved?: Insight[]): Promise<Insight[]> {
  if (saved?.length) return inOrder(facts, saved.map((s) => s.id), "first");
  if (facts.length < 2) return facts;
  const cache: Map<string, Promise<Insight[]>> = (g.__moncafeInsights ??= new Map());
  const key = JSON.stringify(facts);
  if (!cache.has(key)) {
    if (cache.size > 50) cache.clear();
    cache.set(
      key,
      askOrder(facts).catch((e) => {
        console.warn("[moncafe] insights not ordered:", e instanceof Error ? e.message : e);
        setTimeout(() => cache.delete(key), 60_000);
        return facts;
      }),
    );
  }
  return cache.get(key)!;
}

async function sources() {
  const [store, rows, knowledge, costs] = await Promise.all([readStore(), pastRows(), getKnowledge(), getCosts()]);
  const before = (week: string) => [...rows].filter(([start]) => start < week).map(([start, r]) => pastWeek(start, r, knowledge, costs));
  return { store, rows, knowledge, costs, before };
}

/** For the dashboard: a week as it stands now. */
export async function scheduleInsights(week: string, now = new Date()): Promise<Insight[]> {
  const { store, rows, knowledge, costs, before } = await sources();
  const w = store.weeks[week];
  if (w) return ordered(weekFacts(store, w, before(week), knowledge, localDay(now)), w.insights);
  const mine = rows.get(week);
  if (!mine) return [];
  const others = [...rows].filter(([start]) => start !== week).map(([start, r]) => pastWeek(start, r, knowledge, costs));
  return ordered(pastFacts(pastWeek(week, mine, knowledge, costs), others));
}

const EMOJI: Record<string, string> = { gap: "👥", short: "📅", full: "⏳" };

/** The workflow's Find Insights step: a schedule that was just built and isn't saved yet. `text`: the top three, for Telegram. */
export async function newInsights(s: SavedWeek, now = new Date()): Promise<{ text: string; items: Insight[] }> {
  const { store, knowledge, before } = await sources();
  saveWeek(store, structuredClone(s)); // only in this copy
  const items = await ordered(weekFacts(store, store.weeks[s.weekStart], before(s.weekStart), knowledge, localDay(now)));
  const text = items.slice(0, 3).map((x) => `${EMOJI[x.id.split("|")[0]] ?? "📍"} ${x.title}. ${x.text}`).join("\n");
  return { text: text || "✅ Nothing stands out this week.", items };
}

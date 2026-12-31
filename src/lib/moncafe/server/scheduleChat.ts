// Questions and requests about the staff schedule, in KoreFi's chat. The AI answers, or says what change is wanted.
// It never makes one: a change comes back as buttons, worked out from the schedule's own rules, for the owner to press.
// Server only.

import { ROLES, timeText } from "../knowledge";
import { ask } from "./ai";
import { askClaude } from "./claude";
import type { ChatModelId } from "../models";
import type { ShiftRef } from "./cover";
import type { Turn } from "./assistant";
import { PICKED_TIMEOUT, withPicked } from "./chatModels";
import { whoCanTake, type ScheduleAction } from "./invites";
import { getKnowledge, withKnowledge } from "./knowledge";
import { localDay } from "./phrases";
import { openInvites } from "./links";
import { listPeople } from "./people";
import { outletsText, sharesOutlet, worksAt } from "../people";
import { dayText, shiftText } from "./schedule";
import { NO_STAFF_LIST, toBuild, type ToBuild } from "./scheduleRun";
import { scheduleView as wholeView, type ScheduleView, type WeekView } from "./weeks";

/** What the dashboard beside the chat shows. No outlets: all of them. */
export type ScheduleFilter = { week?: string; outlets?: string[] };
export type ScheduleAnswer = { text: string; view?: ScheduleFilter; buttons?: { label: string; action: ScheduleAction }[] };

const INSTRUCTIONS =
  "You answer a restaurant owner's questions about their staff schedule, in KoreFi's chat. Use only the schedule, and the staff and managers, given. Reply with one JSON object and nothing else:\n" +
  '{"answer": string, "look"?: "YYYY-MM-DD", "view"?: {"week"?: "YYYY-MM-DD", "outlets"?: string[]}, "change"?: {"do": "cover" | "out" | "invite" | "build", "person"?: string, "date"?: "YYYY-MM-DD", "to"?: string}}\n' +
  "answer: 1 to 3 short plain sentences, the direct answer first. No markdown, no emoji. Write dates like Mon, Dec 7. If the schedule can't answer it, say so and say what you can answer.\n" +
  "look: you're given one week in full, and can open any other listed week. If the question is about another listed week, reply with only {\"look\": its Monday} and you'll be asked again with that week. Never say you don't have a listed week.\n" +
  "view: only when they want to see or filter the dashboard. outlets: the full names to show, or [] for all. To leave outlets out, list the others. week: a listed week's Monday.\n" +
  "change: when they ask for a change, or who could take someone's shift. cover: someone else should take a person's shift (to: who, if they said). Use it for every \"who can cover…\" question too: KoreFi then works out who is free and shows the names. out: a person can't work. invite: send staff their shifts. build: run the schedule agent now to make next week's schedule (also when they say yes to that). person: the full name from the schedule. You can't make changes yourself, so never say one is done.\n" +
  "If they ask when the schedule agent runs or sends, or to change that time, say they can write it like \"Run it every Thursday at 9 AM\" and you'll offer a button to change it. Don't say you can't.\n" +
  "Don't rank or judge anyone by sick days.";

const describe = (s: WeekView["shifts"][number]) =>
  `${s.person ?? "NOBODY"} (${[ROLES[s.role], s.why?.toLowerCase(), s.covered && "covered", !s.why && s.status === "out" && "can't work", s.asked && `asked ${s.asked}`, s.status === "waiting" && "hasn't replied", s.status === "confirmed" && "confirmed", s.coverFor && `covers ${s.coverFor}`].filter(Boolean).join(", ")})`;

function weekText(w: WeekView): string {
  const lines = w.outlets.flatMap((o) => {
    const mine = w.shifts.filter((s) => s.outlet === o.name);
    return [
      `${o.name} (manager ${o.manager}): ${o.hours} hours, $${o.cost} labor, ${o.laborPct}% of sales`,
      ...[...new Set(mine.map((s) => s.date))].sort().map((date) => {
        const on = mine.filter((s) => s.date === date);
        return `  ${dayText(date)}: ${[...new Set(on.map((s) => s.start))].map((t) => `${timeText(t)}–${timeText(on.find((s) => s.start === t)!.end)} ${on.filter((s) => s.start === t).map(describe).join(", ")}`).join("; ")}`;
      }),
    ];
  });
  return `Week of ${w.weekLabel} (${w.weekStart}), ${w.past ? "already worked" : "the agent's schedule"}, labor target ${w.target}:\n${lines.join("\n")}${w.busy?.length ? `\nBusy and quiet days:\n${w.busy.map((b) => b.text).join("\n")}` : ""}`;
}

/** Before there's any schedule. The knowledge base (hours, managers, staff per shift, rules) still answers a lot. */
const NO_WEEK =
  "You are KoreFi, talking with a restaurant manager in the Shifts chat. No staff schedule has been built yet. Reply with one JSON object and nothing else:\n" +
  '{"answer": string, "change"?: {"do": "build"}}\n' +
  "answer: 1 to 3 short plain sentences that answer what they just said, using the conversation. No markdown, no emoji. Don't repeat an earlier answer word for word.\n" +
  "You can answer about opening hours, managers, how many people each shift needs and the schedule rules, from the knowledge base, and about who the staff and managers are, from Users and access. You can't know who is working on a day, who can cover or who has answered until a schedule is built: say that, and what you can do instead. If a message is vague, say what's missing and ask what they'd like. Never make up names or shifts.\n" +
  "change: only when they ask you to run the schedule agent or make the schedule, or say yes to that. KoreFi then shows a button that does it. Never say it's running or done, and never tell them to run it themselves.";

/** Settings → Users and access: the staff and managers at these outlets (empty: all), invited ones too. No emails. */
export async function teamText(only: string[]): Promise<string> {
  const [people, invites, known] = await Promise.all([listPeople(), openInvites(), getKnowledge()]);
  const here = new Set(people.map((p) => p.email));
  const all = [...people.map((p) => ({ ...p, invited: false })), ...invites.filter((i) => !here.has(i.email)).map((i) => ({ ...i, invited: true }))];
  const names = (role: "manager" | "staff") => all.filter((p) => p.role === role && sharesOutlet({ outlets: only }, p)).map((p) => `${p.name} (${p.outlets.length ? p.outlets.join(", ") : outletsText(p).toLowerCase()}${p.invited ? "; invited, hasn't signed in yet" : ""})`).join("; ") || "none added yet";
  // By outlet too: the AI leaves out whoever is at "every outlet" when asked about one.
  const byOutlet = known.outlets.filter((o) => worksAt({ outlets: only }, o.name)).map((o) => `${o.name}: ${all.filter((p) => p.role === "manager" && worksAt(p, o.name)).map((p) => p.name).join(" and ") || "none"}`).join("; ");
  return `Staff and managers, from Users and access. For who works here and who manages an outlet this is right, even where the schedule or the knowledge base names someone else. It doesn't say anyone's job, days or hours.\nManagers: ${names("manager")}\nManagers at each outlet (name all of them when asked): ${byOutlet}\nStaff: ${names("staff")}`;
}

type Said = { answer?: string; look?: string; view?: ScheduleFilter; change?: { do?: string; person?: string; date?: string; to?: string } };
/** The model's JSON, with or without a code fence. Plain text is taken as the answer. */
export function parseSaid(text: string): Said {
  try {
    const v: unknown = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (v && typeof v === "object") return v as Said;
  } catch {}
  return { answer: text };
}

const first = (n: string) => n.split(" ")[0];

/** Building next week, as a button, or why it can't be done. */
export function offerBuild(b: ToBuild | null): ScheduleAnswer {
  if (!b) return { text: "Next week is already built, so there’s nothing to run." };
  if (!b.staffList) return { text: `I can’t build ${b.label} yet. ${NO_STAFF_LIST}` };
  return { text: `I can build next week, ${b.label}, now. It takes up to a minute and covers every outlet. Staff aren’t messaged until someone sends the invites.`, buttons: [{ label: "Build next week", action: { do: "build", week: b.week } }] };
}

/** A wanted change as buttons, or why it can't be done. */
export async function offer(c: NonNullable<Said["change"]>, v: ScheduleView): Promise<ScheduleAnswer> {
  const w = v.week!;
  if (w.past) return { text: "That week is over, so it can't be changed." };
  if (c.do === "invite") return v.toInvite.length ? { text: `This sends ${v.toInvite.map(first).join(", ")} their shifts for ${w.weekLabel} in the staff group.`, buttons: [{ label: "Send invites", action: { do: "invite", week: w.weekStart } }] } : { text: "Everyone on Telegram has already been invited." };
  const who = c.person?.toLowerCase() ?? "";
  const theirs = w.shifts.filter((s) => s.person && who && (s.person.toLowerCase() === who || first(s.person).toLowerCase() === who) && !s.covered);
  const on = c.date ? theirs.filter((s) => s.date === c.date) : theirs;
  if (!theirs.length) return { text: c.person ? `${c.person} has no shifts in the week of ${w.weekLabel}.` : "Whose shift do you want to change?" };
  if (!on.length) return { text: `${theirs[0].person} isn't working on ${dayText(c.date!)}. They work ${theirs.map((s) => dayText(s.date)).join("; ")}.` };
  if (new Set(on.map((s) => s.person)).size > 1) return { text: `Which ${first(on[0].person!)}? ${[...new Set(on.map((s) => `${s.person} at ${s.outlet}`))].join(", or ")}.` };
  if (on.length > 1) return { text: `Which day? ${first(on[0].person!)} works ${on.map((s) => dayText(s.date)).join("; ")}.` };
  const s = on[0];
  const shift: ShiftRef = { date: s.date, outlet: s.outlet, part: s.part, role: s.role, person: s.person };
  const about = `${s.person}, ${ROLES[s.role].toLowerCase()} at ${s.outlet}, ${shiftText(s)}.`;
  if (c.do === "out" && s.status !== "out") return { text: `${about} Mark them as can't work? Their manager is told, and can choose who covers.`, buttons: [{ label: `${first(s.person!)} can't work`, action: { do: "out", week: w.weekStart, shift } }] };
  if (s.asked) return { text: `${s.asked} has already been asked to take this shift and hasn't replied yet.` };
  const can = await whoCanTake(w.weekStart, shift);
  if (!can.length) return { text: `${about} Nobody else can take this shift within the rules.` };
  const to = c.to?.toLowerCase();
  const named = to ? can.filter((x) => x.name.toLowerCase() === to || first(x.name).toLowerCase() === to) : [];
  const show = named.length ? named : can.slice(0, 3);
  return {
    text: `${about} ${to && !named.length ? `${c.to} can't take it within the rules. These people can:` : named.length ? "Go ahead?" : "Who should take it?"}`,
    buttons: show.map((x) => ({ label: x.ask ? `Ask ${x.name}` : `Give it to ${x.name}`, action: { do: "take", week: w.weekStart, shift, name: x.name } })),
  };
}

/** The listed week a message names by date ("the week of Nov 16"). The AI can't be relied on to open it. */
export function weekNamed(question: string, weeks: { start: string }[]): string | undefined {
  const m = question.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})\b/i);
  if (!m) return undefined;
  const day = `${m[1]} ${Number(m[2])}`.toLowerCase();
  const dayOf = (start: string, i: number) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).toLowerCase();
  return weeks.find((w) => Array.from({ length: 7 }, (_, i) => dayOf(w.start, i)).includes(day))?.start;
}

/** Only these outlets: what a manager's phone may be told about. */
export function narrow(v: ScheduleView, outlets: string[]): ScheduleView {
  if (!outlets.length || !v.week) return v;
  const w = v.week;
  const at = (o: string) => outlets.includes(o);
  const shifts = w.shifts.filter((s) => at(s.outlet));
  const people = new Set(shifts.map((s) => s.person));
  return { ...v, hours: null, toInvite: v.toInvite.filter((n) => people.has(n)), week: { ...w, shifts, outlets: w.outlets.filter((o) => at(o.name)), lates: w.lates?.filter((l) => at(l.outlet)), problems: [], busy: w.busy?.filter((b) => at(b.outlet)) } };
}

/** `only`: a manager's outlets; empty is all. `model`: Claude, if they picked it on the phone. `gemini`: the model picked in the desktop chat. */
export async function askSchedule(question: string, history: Turn[], seen: ScheduleFilter = {}, now = new Date(), only: string[] = [], model: ChatModelId = "free", gemini?: string): Promise<ScheduleAnswer> {
  const scheduleView = async (week: string | undefined, at: Date) => narrow(await wholeView(week, at), only);
  let v = await scheduleView(seen.week, now);
  const [instructions, team] = await Promise.all([
    withKnowledge(v.week ? INSTRUCTIONS : NO_WEEK),
    // The schedule can still be answered from without it.
    teamText(only).catch((e) => (console.warn("[moncafe] people not read:", e instanceof Error ? e.message : e), "")),
  ]);
  const today = `Today is ${now.toDateString()} (${localDay(now)}).\n${team}`;
  const talk = `${history.length ? `Conversation so far:\n${history.slice(-6).map((t) => `${t.role === "user" ? "Owner" : "KoreFi"}: ${t.text}`).join("\n")}\n\n` : ""}Owner: ${question}`;
  const reply = async (prompt: string) => {
    if (gemini) return parseSaid((await withPicked(gemini, () => ask({ instructions, prompt, model: gemini, timeoutMs: PICKED_TIMEOUT }))).text);
    const claude = model === "free" ? null : await askClaude(model, prompt, instructions);
    if (claude) return parseSaid(claude);
    // The AI service is sometimes busy for a moment.
    const { text } = await ask({ instructions, prompt }).catch(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return ask({ instructions, prompt });
    });
    return parseSaid(text);
  };
  if (!v.week) {
    const next = await toBuild(now);
    const can = !next ? "Building a schedule isn't set up for this restaurant yet." : next.staffList ? `You can offer to build next week, ${next.label}.` : `Next week, ${next.label}, can't be built yet, so never offer to build it. ${NO_STAFF_LIST}`;
    const r = await reply(`${today}\n${only.length ? `They manage: ${only.join(", ")}.\n` : ""}${can}\n\n${talk}`);
    if (r.change?.do === "build" && next) return offerBuild(next);
    return { text: r.answer?.trim() || "I couldn't work that out. Try asking another way." };
  }
  const before = v.week.weekStart;
  const named = weekNamed(question, v.weeks);
  if (named && named !== before) {
    const other = await scheduleView(named, now);
    if (other.week) v = other;
  }
  const said = () => reply(`${today}\nWeeks you can look at: ${v.weeks.map((w) => `${w.label} (${w.start})`).join(", ")}\n\n${weekText(v.week!)}\n\n${talk}`);
  let r = await said();
  if (r.look && r.look !== v.week!.weekStart && v.weeks.some((w) => w.start === r.look)) {
    v = await scheduleView(r.look, now);
    r = await said();
  }
  const moved = v.week!.weekStart !== before;
  if (r.change?.do === "build") return offerBuild(await toBuild(now));
  if (r.change?.do) return { ...(await offer(r.change, v)), ...(moved && { view: { week: v.week!.weekStart, outlets: seen.outlets } }) };
  const outlets = Array.isArray(r.view?.outlets) ? r.view.outlets.filter((n) => v.week!.outlets.some((o) => o.name === n)) : undefined;
  const week = v.weeks.some((w) => w.start === r.view?.week) ? r.view!.week : v.week!.weekStart;
  return { text: r.answer?.trim() || "I couldn't work that out. Try asking another way.", view: r.view || week !== before ? { week, outlets: outlets ?? seen.outlets } : undefined };
}

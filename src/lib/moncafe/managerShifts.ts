// The real schedule as a manager's phone shows it: only their outlets, this week and later. Shared by the server
// (server/managerShifts) and the phone app (mobile/ManagerShifts). The Schedule agent makes and keeps it.
import type { CoverOption, LateSeen, ShiftRef } from "./server/cover";
import type { SeenShift } from "./server/weeks";
import { firstName } from "./managerPractice";
import { ROLES, timeText } from "./knowledge";
import { dayOfMonth, weekday } from "./staffPractice";

export type { CoverOption, LateSeen, ShiftRef, SeenShift };
/** `out`: can't work, with nobody in their place yet. `waiting`: invited, no answer. */
export type OutletWeek = { name: string; shifts: number; open: number; out: number; waiting: number; confirmed: number };
/**
 * A shift with nobody on it. `asking`: who has been asked. `call`: they didn't answer, so phone them. `mine`: the manager
 * is sorting it out. `options`: who can take it, the best first.
 */
export type Gap = { week: string; shift: ShiftRef; start: number; end: number; state: "open" | "asked" | "call" | "mine"; asking?: string; phone?: string; options: CoverOption[]; today: boolean };
export type Ask = { id: string; kind: "swap" | "off"; date: string; from: string; to?: string; outlet: string; start?: number; end?: number };
export type PhoneWeek = { start: string; label: string; when: "this" | "next" | "later"; outlets: OutletWeek[]; shifts: SeenShift[]; toInvite: string[] };
/** `last`: the newest week there was, when none is current. `canSend`: KoreFi can message staff. */
export type ManagerShifts = { weeks: PhoneWeek[]; lates: LateSeen[]; gaps: Gap[]; asks: Ask[]; canSend: boolean; last?: string };

export type ManagerShiftAction =
  | { do: "build"; week: string }
  | { do: "invite"; week: string }
  | { do: "out" | "mine" | "covered" | "next"; week: string; shift: ShiftRef }
  | { do: "take"; week: string; shift: ShiftRef; name: string }
  | { do: "answer"; kind: Ask["kind"]; id: string; yes: boolean };

export const roleOf = (s: Pick<ShiftRef, "role">) => ROLES[s.role];
export const hoursAt = (s: { start: number; end: number }) => `${timeText(s.start)}–${timeText(s.end)}`;
export const sameRef = (a: ShiftRef, b: ShiftRef) => a.date === b.date && a.outlet === b.outlet && a.part === b.part && a.role === b.role && a.person === b.person;
export const refOf = ({ date, outlet, part, role, person }: ShiftRef): ShiftRef => ({ date, outlet, part, role, person });

export type ShiftTodo = { key: string; title: string; detail: string; go: string; facts: [string, string][]; urgent: boolean; open: { at: "gap"; gap: Gap } | { at: "asks" } | { at: "invite"; week: string } | { at: "shifts" } };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What needs the manager in the real schedule, the most urgent first. Nothing for what KoreFi is already waiting on. */
export function shiftTodos(v: ManagerShifts): ShiftTodo[] {
  const out: ShiftTodo[] = [];
  const at = (g: Gap) => `${g.shift.outlet}, ${g.today ? "today" : `${weekday(g.shift.date)} ${dayOfMonth(g.shift.date)},`} ${hoursAt(g)}`;
  const gapKey = (g: Gap) => ["gap", g.state, g.asking, ...Object.values(refOf(g.shift))].join("|");
  const need = v.gaps.filter((g) => g.state === "open" || g.state === "call").sort((a, b) => Number(b.today) - Number(a.today) || a.shift.date.localeCompare(b.shift.date) || a.start - b.start);
  const gapTodo = (g: Gap): ShiftTodo =>
    g.state === "call"
      ? { key: gapKey(g), title: `Call ${firstName(g.asking!)}`, detail: `No answer about covering ${at(g)}`, go: "See what to do", facts: [], urgent: g.today, open: { at: "gap", gap: g } }
      : { key: gapKey(g), title: g.shift.person ? `${firstName(g.shift.person)} can’t work` : `Nobody is on a shift`, detail: at(g), go: g.options.length ? "Choose who covers" : "See the shift", facts: [["Role", roleOf(g.shift)], ["Can cover", String(g.options.length)]], urgent: g.today, open: { at: "gap", gap: g } };
  for (const l of v.lates.filter((l) => l.state === "asked" || l.state === "called")) out.push({ key: `late|${l.person}|${l.date}|${l.start}`, title: `${firstName(l.person)} isn’t in yet`, detail: `${l.outlet}, started at ${timeText(l.start)}. ${l.state === "called" ? "I messaged and called" : "I sent a message"}`, go: "See today’s shifts", facts: [], urgent: true, open: { at: "shifts" } });
  out.push(...need.filter((g) => g.today).map(gapTodo));
  if (v.asks.length) out.push({ key: `asks|${v.asks.map((a) => a.kind + a.id).join()}`, title: `${many(v.asks.length, "request")} to answer`, detail: `From ${[...new Set(v.asks.map((a) => firstName(a.from)))].join(" and ")}`, go: "Answer", facts: [], urgent: false, open: { at: "asks" } });
  const later = need.filter((g) => !g.today);
  // A week that's just been planned can have several: one line for them.
  if (later.length > 2) out.push({ key: `gaps|${later.map(gapKey).join()}`, title: `${many(later.length, "shift")} with nobody`, detail: `The first is ${at(later[0])}`, go: "See the shifts", facts: [], urgent: false, open: { at: "shifts" } });
  else out.push(...later.map(gapTodo));
  for (const w of v.weeks.filter((w) => w.toInvite.length)) out.push({ key: `invite|${w.start}|${w.toInvite.length}`, title: w.when === "this" ? "This week isn’t sent" : "Next week is ready", detail: `${w.label}. ${many(w.toInvite.length, "person").replace("persons", "people")} to invite`, go: "Check and invite", facts: [["Shifts", String(w.outlets.reduce((n, o) => n + o.shifts, 0))], ["Nobody on", String(w.outlets.reduce((n, o) => n + o.open + o.out, 0))]], urgent: false, open: { at: "invite", week: w.start } });
  return out;
}

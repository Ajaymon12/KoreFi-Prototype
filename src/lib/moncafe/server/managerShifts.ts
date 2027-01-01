// What a manager sees and does with the Schedule agent's schedule from the phone app, at their own outlets only.
// The rules are cover.ts's: this picks what's theirs, and turns their taps into its steps. Server only.
import type { Ask, Gap, ManagerShiftAction, ManagerShifts, OutletWeek, PhoneWeek } from "../managerShifts";
import { refOf } from "../managerShifts";
import type { Knowledge } from "../knowledge";
import type { DemoStaffId } from "../demoStaff";
import { DAY, isoDay } from "../time";
import { askedFor, chooseCover, coverOptions, decideDayOff, decideTrade, inviteStaff, isOver, latesOn, markOut, mine, outletOf, phoneOf, problemFor, takeShift, toInvite, type Ctx, type Store } from "./cover";
import { localDay } from "./phrases";
import { mondayOf } from "./schedule";

/** `outlets` empty: every outlet. `bots`: staff who are played by bots. */
export function managerView(store: Store, outlets: string[], o: { knowledge: Knowledge; bots: Map<string, DemoStaffId>; now: Date; canSend: boolean }): ManagerShifts {
  const theirs = (name: string) => !outlets.length || outlets.includes(name);
  const today = localDay(o.now);
  const thisWeek = mondayOf(today);
  const next = isoDay(Date.parse(`${thisWeek}T00:00:00Z`) + 7 * DAY);
  const live = Object.keys(store.weeks).filter((w) => w >= thisWeek).sort();
  const messaged = [...new Set([...o.bots.keys(), ...Object.keys(store.members)])];
  const gaps: Gap[] = [];
  const weeks = live.map((start): PhoneWeek => {
    const w = store.weeks[start];
    const shifts = w.shifts.filter((s) => theirs(s.outlet)).map((s) => ({ ...s, asked: askedFor(store, start, s) }));
    for (const s of shifts) {
      if ((s.person && s.status !== "out") || isOver(s, o.now)) continue;
      const p = s.person ? problemFor(store, start, s) : undefined;
      const state = p?.state === "asked" ? "asked" : p?.state === "call" ? "call" : p?.state === "manual" ? "mine" : "open";
      const ref = refOf(s);
      gaps.push({ week: start, shift: ref, start: s.start, end: s.end, state, asking: s.asked, phone: state === "call" ? phoneOf(store, start, s.asked!) : undefined, options: coverOptions(store, start, ref, o), today: s.date === today });
    }
    const row = (name: string): OutletWeek => {
      const at = shifts.filter((s) => s.outlet === name);
      const n = (f: (s: (typeof at)[number]) => boolean) => at.filter(f).length;
      return { name, shifts: at.length, open: n((s) => !s.person), out: n((s) => !!s.person && s.status === "out"), waiting: n((s) => s.status === "waiting"), confirmed: n((s) => s.status === "confirmed") };
    };
    return {
      start,
      label: w.weekLabel,
      when: start === thisWeek ? "this" : start === next ? "next" : "later",
      outlets: w.outlets.filter((x) => theirs(x.name)).map((x) => row(x.name)),
      shifts,
      toInvite: toInvite(store, start, messaged, o.now).filter((n) => theirs(w.people.find((p) => p.name === n)?.outlet ?? "")),
    };
  });
  const asks: Ask[] = [
    ...store.trades.filter((t) => t.state === "approve" && theirs(t.shift.outlet)).map((t): Ask => ({ id: t.id, kind: "swap", date: t.shift.date, from: t.from, to: t.taker, outlet: t.shift.outlet, start: t.shift.start, end: t.shift.end })),
    ...store.dayOffs.filter((d) => d.state === "open" && d.date >= today).flatMap((d): Ask[] => {
      const outlet = outletOf(store, d.person) ?? "";
      if (!theirs(outlet)) return [];
      const s = store.weeks[mondayOf(d.date)]?.shifts.find((x) => x.person === d.person && x.date === d.date && x.status !== "out");
      return [{ id: d.id, kind: "off", date: d.date, from: d.person, outlet, start: s?.start, end: s?.end }];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return {
    weeks: weeks.filter((w) => w.outlets.length),
    lates: live.includes(thisWeek) ? latesOn(store, thisWeek, today).filter((l) => theirs(l.outlet)) : [],
    gaps,
    asks,
    canSend: o.canSend,
    last: live.length ? undefined : store.weeks[Object.keys(store.weeks).sort().at(-1) ?? ""]?.weekLabel,
  };
}

/** One tap. `ctx.outlets` keeps it to their outlets. Returns what happened. */
export async function managerDoes(store: Store, a: Exclude<ManagerShiftAction, { do: "build" }>, ctx: Ctx): Promise<string> {
  switch (a.do) {
    case "invite":
      return inviteStaff(store, a.week, ctx);
    case "out":
      return markOut(store, a.week, a.shift, ctx);
    case "take":
      return takeShift(store, a.week, a.shift, a.name, ctx);
    case "answer":
      return a.kind === "swap" ? decideTrade(store, a.id, a.yes, ctx) : decideDayOff(store, a.id, a.yes, ctx);
    case "mine":
    case "covered":
    case "next": {
      if (!mine(ctx, a.shift.outlet)) return "Another manager looks after this outlet.";
      const s = store.weeks[a.week]?.shifts.find((x) => JSON.stringify(refOf(x)) === JSON.stringify(refOf(a.shift)));
      const p = s && problemFor(store, a.week, s);
      if (!p) return "This shift has changed since. Look at the schedule again.";
      return chooseCover(store, p.id, a.do === "mine" ? "me" : a.do === "covered" ? "called" : "next", ctx);
    }
  }
}

const text = (v: unknown, most = 80) => typeof v === "string" && !!v && v.length <= most;
/** What the browser sent, checked. Null: not something a manager can do. */
export function actionFrom(v: unknown): ManagerShiftAction | null {
  const a = v as (Partial<Record<string, unknown>> & { shift?: Record<string, unknown> }) | null;
  if (!a || typeof a !== "object") return null;
  if (a.do === "answer") return (a.kind === "swap" || a.kind === "off") && text(a.id) && typeof a.yes === "boolean" ? { do: "answer", kind: a.kind, id: a.id as string, yes: a.yes } : null;
  if (!text(a.week)) return null;
  if (a.do === "build" || a.do === "invite") return { do: a.do, week: a.week as string } as ManagerShiftAction;
  const s = a.shift;
  if (!s || !["date", "outlet", "part", "role"].every((k) => text(s[k])) || !(s.person === null || text(s.person))) return null;
  const shift = refOf(s as never);
  if (a.do === "take") return text(a.name) ? { do: "take", week: a.week as string, shift, name: a.name as string } : null;
  return a.do === "out" || a.do === "mine" || a.do === "covered" || a.do === "next" ? { do: a.do, week: a.week as string, shift } : null;
}

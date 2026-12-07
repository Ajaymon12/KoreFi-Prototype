// Inviting staff to their shifts, and what the manager does when someone can't work. The rules only: it works on a
// `Store` and talks through `Io`, so it can be tested without Telegram or Supabase (server/invites connects the two).
//
//   Invite staff → each person accepts, declines, or accepts and cancels later.
//   Can't work (declined, cancelled, or the manager texts "Tessa is sick Tuesday") → the manager gets who can cover,
//   and taps a name. Only then is that person asked. A yes fills the shift; a no brings back the names that are left.
//
// Nobody answers a cover request → the manager is told to call them, with their number.
//   Staff can offer a shift ("Can someone take my Friday?") → a colleague who can work it takes it → the manager approves.
//   Long shifts get a meal-break reminder. People with a second job are never asked to cover.
//
// Managers can also swap a shift, see who hasn't clocked in and approve days off. Staff are played by bots
// (lib/moncafe/demoStaff), whose replies are scripted: queued here, sent by the tick. Real people can join in the staff
// group and reply with buttons.

import type { Insight } from "./insights";
import type { DemoStaffId } from "../demoStaff";
import { ROLES, type Knowledge } from "../knowledge";
import { DAY, isoDay } from "../time";
import { noShows, startOf } from "./clockins";
import { localDay, type StaffSays } from "./phrases";
import { canWork, dayText, hoursOf, mondayOf, reliability, shiftText, type Person, type Schedule, type Shift } from "./schedule";
import { escapeHtml, type Button } from "./telegram";

export type SavedWeek = Pick<Schedule, "weekStart" | "weekLabel" | "target" | "totals" | "outlets" | "shifts" | "people" | "problems" | "busy"> & { /** What the run's Find Insights step found, in its order. */ insights?: Insight[] };
type Why = "declined" | "cancelled" | "sick" | "no-show" | "day off" | "swap";
/** A shift whose person can't work it (or is being swapped). `asked`: who has been invited to cover and hasn't answered. `chat`: the manager's. */
/** `call`: `asked` didn't reply, and the manager was told to phone them. */
export type Problem = { id: string; chat: string; week: string; shift: Shift; who: string; why: Why; tried: string[]; asked?: string; state: "open" | "asked" | "call" | "covered" | "manual"; messageId?: number; text?: string; options: string[] };
/** `problem`: a Problem's id, or a Trade's for "take". `date`: the shift's day, for "break". */
export type Job = { at: number; do: "reply" | "cancel" | "cover" | "remind" | "late" | "clock" | "ask-off" | "break" | "ask-swap" | "take"; person: string; week: string; problem?: string; date?: string };
/** Someone offering their shift to a colleague: `offered` in the staff group, `approve` once `taker` said yes, then the manager decides. */
export type Trade = { id: string; chat: string; week: string; shift: Shift; from: string; taker?: string; state: "offered" | "approve" | "done" | "no"; messageId?: number; text?: string };
export type DayOff = { id: string; chat: string; person: string; date: string; state: "open" | "yes" | "no"; messageId?: number; text: string };
/** `members`: real people who joined in the staff group, and their Telegram id. */
export type Store = { dayOffs: DayOff[]; members: Record<string, number>; latest: string | null; weeks: Record<string, SavedWeek>; out: { person: string; date: string }[]; problems: Problem[]; queue: Job[]; trades: Trade[]; nextId: number };
export const emptyStore = (): Store => ({ dayOffs: [], members: {}, latest: null, weeks: {}, out: [], problems: [], queue: [], trades: [], nextId: 1 });

export type Io = {
  /** To a manager's chat. Returns the message's id. */
  manager: (chat: string, html: string, buttons?: Button[][]) => Promise<number>;
  editManager: (chat: string, messageId: number, html: string) => Promise<void>;
  /** KoreFi, in the staff group. */
  group: (html: string, buttons?: Button[][]) => Promise<void>;
  /** A staff member's own bot, in the staff group. */
  staff: (person: string, text: string) => Promise<void>;
};
/**
 * `bots`: staff played by bots, by name, and which script they follow. `chat`: where this came from (the owner's chat
 * for anything that starts by itself). `boss`: set in a manager's own chat, where only their outlets can be changed.
 */
export type Ctx = { knowledge: Knowledge; bots: Map<string, DemoStaffId>; now: Date; chat: string; boss?: string; chatFor: (outlet: string) => string; io: Io };

const first = (name: string) => name.split(" ")[0];
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Minutes from now until a shift starts (below 0: it has started). */
const startsIn = (s: Shift, now: Date) => (Date.parse(`${s.date}T00:00:00Z`) - Date.parse(`${localDay(now)}T00:00:00Z`)) / 60_000 + s.start - now.getHours() * 60 - now.getMinutes();
const inText = (min: number) => (min <= 0 ? "It has already started" : min < 90 ? `Starts in ${Math.round(min)} minutes` : min < 36 * 60 ? `Starts in ${Math.round(min / 60)} hours` : `Starts in ${Math.round(min / 1440)} days`);
const managerOf = (k: Knowledge, outlet: string) => k.outlets.find((o) => o.name === outlet)?.managerId;
const mine = (ctx: Ctx, outlet: string) => !ctx.boss || managerOf(ctx.knowledge, outlet) === ctx.boss;
/** Gets invites in the staff group: a bot, or a real person who joined. */
const onTelegram = (store: Store, ctx: Ctx, name: string) => ctx.bots.has(name) || name in store.members;
/** A name in the staff group. A real person is notified. */
const tag = (store: Store, name: string) => (name in store.members ? `<a href="tg://user?id=${store.members[name]}">${escapeHtml(first(name))}</a>` : `<b>${escapeHtml(first(name))}</b>`);
/** Yes and No, for real people. Only the invited person's tap counts (staffTap). */
const yesNo = (store: Store, name: string, data: string): Button[][] | undefined => (name in store.members ? [[{ text: "Yes", data: `${data}:${store.members[name]}:y` }, { text: "No", data: `${data}:${store.members[name]}:n` }]] : undefined);
type Same = Pick<Shift, "date" | "outlet" | "part" | "role">;
const sameShift = (a: Same, b: Same) => a.date === b.date && a.outlet === b.outlet && a.part === b.part && a.role === b.role;

// ───────── Schedules ─────────

/** Keeps the schedule the managers see. Building a week again starts its invites over. */
export function saveWeek(store: Store, s: SavedWeek) {
  const keep = Object.keys(store.weeks).filter((w) => w !== s.weekStart).sort().slice(-2);
  const { weekStart, weekLabel, target, totals, outlets, shifts, people, problems, busy, insights } = s;
  store.weeks = { ...Object.fromEntries(keep.map((w) => [w, store.weeks[w]])), [weekStart]: { weekStart, weekLabel, target, totals, outlets, shifts, people, problems, busy, insights } };
  store.latest = weekStart;
  const live = (w: string) => w !== weekStart && w in store.weeks;
  store.problems = store.problems.filter((p) => live(p.week));
  store.trades = store.trades.filter((t) => live(t.week));
  store.queue = store.queue.filter((j) => live(j.week));
  store.out = store.out.filter((o) => live(mondayOf(o.date)));
  store.dayOffs = store.dayOffs.filter((o) => o.date >= keep[0] || o.date >= weekStart);
  // Someone is missed 10 minutes into their shift.
  for (const x of noShows(shifts)) store.queue.push({ at: startOf(x) + 10 * 60_000, do: "clock", person: x.person!, week: weekStart });
}

/** The shifts someone has, with any they've been asked to cover. */
const theirs = (store: Store, name: string): Shift[] => [
  ...Object.values(store.weeks).flatMap((w) => w.shifts.filter((s) => s.person === name && s.status !== "out")),
  ...store.problems.filter((p) => (p.state === "asked" || p.state === "call") && p.asked === name).map((p) => p.shift),
];

/** Who could work a shift within the rules, second jobs included: the outlet's own people first, then the most reliable. */
function eligible(store: Store, p: Pick<Problem, "shift" | "who" | "tried" | "week">, k: Knowledge): { person: Person; hours: number }[] {
  const away = (name: string) => [...store.out, ...store.dayOffs.filter((o) => o.state === "yes")].some((o) => o.person === name && o.date === p.shift.date);
  return (store.weeks[p.week]?.people ?? [])
    .filter((x) => x.name !== p.who && !p.tried.includes(x.name) && !away(x.name) && managerOf(k, x.outlet) === managerOf(k, p.shift.outlet) && canWork(x, p.shift, theirs(store, x.name), k.limits))
    .map((person) => ({ person, hours: theirs(store, person.name).filter((s) => mondayOf(s.date) === p.week).reduce((n, s) => n + hoursOf(s), 0) }))
    .sort((a, b) => Number(b.person.outlet === p.shift.outlet) - Number(a.person.outlet === p.shift.outlet) || reliability(b.person.record) - reliability(a.person.record) || a.hours - b.hours);
}

/** Who can cover a shift: anyone within the rules, except people with a second job (Staff sheet), who are never asked. */
export const candidates = (store: Store, p: Pick<Problem, "shift" | "who" | "tried" | "week">, k: Knowledge) => eligible(store, p, k).filter((c) => !c.person.secondJob);

/** Someone on the week's staff list. */
const personOf = (store: Store, week: string, name: string) => store.weeks[week]?.people.find((x) => x.name === name);
const phoneOf = (store: Store, week: string, name: string) => personOf(store, week, name)?.phone;

// ───────── The manager's message ─────────

const HEAD: Record<Why, (who: string) => string> = { declined: (w) => `⚠️ <b>${w} can't work</b>`, cancelled: (w) => `🚨 <b>${w} cancelled</b>`, sick: (w) => `🤒 <b>${w} is off sick</b>`, "no-show": (w) => `🕒 <b>${w} hasn't clocked in</b>`, "day off": (w) => `🌴 <b>${w} has the day off</b>`, swap: (w) => `🔁 <b>Swap ${w}</b>` };
const said = (p: Person) => (p.record?.asked ? `said yes ${p.record.yes} of ${p.record.asked} times` : "");
const about = (s: Shift) => `${escapeHtml(s.outlet)} · ${shiftText(s)} · ${ROLES[s.role]}`;

async function tellManager(store: Store, p: Problem, ctx: Ctx, note = "") {
  const can = candidates(store, p, ctx.knowledge);
  // A swap is the manager's own change, so it can go to anyone. Cover is asked for on Telegram, or by phone.
  const buttonsFor = p.why === "swap" ? can.slice(0, 5) : can.filter((c) => onTelegram(store, ctx, c.person.name)).slice(0, 3);
  const byPhone = p.why === "swap" ? [] : can.filter((c) => !onTelegram(store, ctx, c.person.name)).slice(0, 4);
  const where = (x: Person) => (x.outlet === p.shift.outlet ? "" : `, ${x.outlet}`);
  const hours = (c: (typeof can)[number]) => `${Math.round(c.hours)} h that week`;
  const phone = (x: Person) => (x.phone ? ` · ${x.phone}` : "");
  // Only the outlet's own people: the ones the manager would have thought of.
  const skipped = eligible(store, p, ctx.knowledge).filter((c) => c.person.secondJob && c.person.outlet === p.shift.outlet).map((c) => c.person.name);
  const theirPhone = p.why === "no-show" ? phoneOf(store, p.week, p.who) : undefined;
  p.options = buttonsFor.map((c) => c.person.name);
  p.state = "open";
  p.asked = undefined;
  p.text = `${HEAD[p.why](escapeHtml(p.who))}\n${about(p.shift)}${["declined", "swap", "day off"].includes(p.why) ? "" : `\n${inText(startsIn(p.shift, ctx.now))}`}${theirPhone ? `\n📞 Call ${escapeHtml(first(p.who))} first: ${escapeHtml(theirPhone)}` : ""}`;
  const body = !can.length
    ? `\n\nNobody can cover this within the rules.${skipped.length ? ` ${escapeHtml(list(skipped.slice(0, 3)))} could, but ${skipped.length > 1 ? "they have second jobs" : "has a second job"}.` : ""}`
    : (buttonsFor.length ? `\n\n${p.why === "swap" ? "Who should have this shift?" : "Who should I ask?"}` : "") +
      (byPhone.length ? `\n\n${buttonsFor.length ? "Or call" : "These people can cover. They aren't on Telegram, so call them"}:\n${byPhone.map((c) => `• ${escapeHtml(`${c.person.name}${where(c.person)} (${[said(c.person), hours(c)].filter(Boolean).join(", ")})${phone(c.person)}`)}`).join("\n")}` : "") +
      (skipped.length ? `\n\nNot asked, second job: ${escapeHtml(list(skipped.slice(0, 3)))}.` : "");
  const buttons = [
    ...buttonsFor.map((c, i) => [{ text: `${p.why === "swap" ? "" : "Ask "}${c.person.name}${where(c.person)} · ${said(c.person) || hours(c)}`, data: `cover:${p.id}:${i}` }]),
    [{ text: p.why === "swap" ? `Keep ${first(p.who)}` : "I'll sort it myself", data: `cover:${p.id}:me` }],
  ];
  p.messageId = await ctx.io.manager(p.chat, note + p.text + body, buttons);
}

const newProblem = (store: Store, week: string, shift: Shift, why: Why, chat: string): Problem => {
  const p: Problem = { id: String(store.nextId++), chat, week, shift: { ...shift }, who: shift.person!, why, tried: [], state: "open", options: [] };
  store.problems.push(p);
  return p;
};

/** `chat`: the outlet's manager, unless a manager asked for this in their own chat. */
async function cantWork(store: Store, week: string, shift: Shift, why: Why, ctx: Ctx, chat = ctx.chatFor(shift.outlet)) {
  const who = shift.person!;
  shift.status = "out";
  if (!store.out.some((o) => o.person === who && o.date === shift.date)) store.out.push({ person: who, date: shift.date });
  await tellManager(store, newProblem(store, week, shift, why, chat), ctx);
}

// ───────── Invites ─────────

const SOON = 8_000;
/** Short for the demo. With real staff these would be hours. */
const REMIND = 60_000;
/** How long someone asked to cover has before the manager is told to call them. Pete waits 15 minutes; short for the demo. */
const ESCALATE = 60_000;
const SWAP_ASK = 240_000;

/** When to remind someone of their meal break: halfway through the shift, and before its 5th hour ends (California). Null: no break. */
function breakAt(s: Shift, k: Knowledge): number | null {
  const { breakAfter, breakMinutes } = k.limits;
  if (!breakMinutes || hoursOf(s) < breakAfter) return null;
  return startOf(s) + Math.min(hoursOf(s) / 2, 4.5) * 3_600_000;
}
function queueBreak(store: Store, s: Shift, person: string, week: string, ctx: Ctx) {
  const at = breakAt(s, ctx.knowledge);
  if (at && at > ctx.now.getTime() && !store.queue.some((j) => j.do === "break" && j.person === person && j.date === s.date)) store.queue.push({ at, do: "break", person, week, date: s.date });
}

/** Sends everyone on Telegram their shifts for the week. Returns what to tell the manager. */
export async function inviteStaff(store: Store, week: string, ctx: Ctx): Promise<string> {
  const w = store.weeks[week];
  if (!w) return "That schedule was replaced. Use the newest message.";
  const names = [...new Set([...ctx.bots.keys(), ...Object.keys(store.members)])].filter((n) => w.people.some((p) => p.name === n && mine(ctx, p.outlet)));
  if (!names.length) return ctx.bots.size ? "None of your staff are on Telegram." : "No staff are on Telegram yet. Add them in KoreFi: Integrations, Telegram.";
  const { breakAfter, breakMinutes } = ctx.knowledge.limits;
  const invited: string[] = [];
  for (const name of names) {
    const theirs = w.shifts.filter((s) => s.person === name && !s.status && startsIn(s, ctx.now) > 0).sort((a, b) => a.date.localeCompare(b.date));
    if (!theirs.length) continue;
    const lines = theirs.map((s) => `• ${shiftText(s)}${breakMinutes && hoursOf(s) >= breakAfter ? ` (${breakMinutes}-minute meal break)` : ""}`);
    await ctx.io.group(`👋 ${tag(store, name)}, your shifts at ${escapeHtml(theirs[0].outlet)}, ${w.weekLabel}:\n${lines.join("\n")}\n\nCan you work these?`, yesNo(store, name, `rsvp:${week}`));
    theirs.forEach((s) => {
      s.status = "waiting";
      queueBreak(store, s, name, week, ctx);
    });
    invited.push(name);
    const script = ctx.bots.get(name);
    if (script && script !== "omar") store.queue.push({ at: ctx.now.getTime() + SOON * invited.length, do: "reply", person: name, week });
    store.queue.push({ at: ctx.now.getTime() + REMIND, do: "remind", person: name, week });
  }
  if (invited.length) return `Invited ${list(invited.map(first))}.`;
  return w.shifts.some((s) => s.status && s.person && names.includes(s.person)) ? "They've already been invited." : "The staff on Telegram have no shifts left in this schedule.";
}

/** Someone's answer to their week. False: there was nothing left to answer. */
async function answerInvite(store: Store, week: string, name: string, yes: boolean, ctx: Ctx): Promise<boolean> {
  const waiting = store.weeks[week]?.shifts.filter((s) => s.person === name && s.status === "waiting") ?? [];
  if (yes) waiting.forEach((s) => (s.status = "confirmed"));
  else for (const s of waiting) await cantWork(store, week, s, "declined", ctx);
  return waiting.length > 0;
}

/** Someone's answer to covering a shift. */
async function answerCover(store: Store, p: Problem, yes: boolean, ctx: Ctx, no = "said no") {
  const name = p.asked!;
  const shift = store.weeks[p.week]?.shifts.find((s) => sameShift(s, p.shift) && s.person === p.who && (s.status === "out" || p.why === "swap"));
  if (!yes || !shift) {
    p.tried.push(name);
    return tellManager(store, p, ctx, `${escapeHtml(first(name))} ${no}.\n\n`);
  }
  const called = p.state === "call";
  await give(store, p, shift, name, ctx);
  if (called && p.messageId) await ctx.io.editManager(p.chat, p.messageId, `${p.text}\n\n✅ ${escapeHtml(first(name))} replied in Telegram.`);
  await ctx.io.manager(p.chat, `✅ <b>${escapeHtml(first(name))} said yes.</b> The shift is covered.\n${about(shift)}`);
}

/** Nobody answered: the manager is told to call them, and says how it went. */
async function escalate(store: Store, p: Problem, ctx: Ctx) {
  const name = first(p.asked!);
  const phone = phoneOf(store, p.week, p.asked!);
  if (p.messageId) await ctx.io.editManager(p.chat, p.messageId, `${p.text}\n\n⏳ Asked ${escapeHtml(name)}. No reply.`);
  p.state = "call";
  p.text = `📞 <b>${escapeHtml(name)} hasn't replied</b>\n${about(p.shift)}\n${inText(startsIn(p.shift, ctx.now))}\n\n${phone ? `Call ${escapeHtml(name)}: ${escapeHtml(phone)}` : `There's no phone number for ${escapeHtml(name)} in the Staff sheet.`}`;
  p.messageId = await ctx.io.manager(p.chat, p.text, [[{ text: `${name} will cover`, data: `cover:${p.id}:called` }], [{ text: "Ask someone else", data: `cover:${p.id}:next` }], [{ text: "I'll sort it myself", data: `cover:${p.id}:me` }]]);
}

/** Moves a shift to someone else. Once staff were invited, the new person has it confirmed, with a break reminder. */
function moveShift(store: Store, shift: Shift, name: string, from: string, week: string, ctx: Ctx) {
  const invited = !!shift.status;
  Object.assign(shift, { person: name }, invited ? { status: "confirmed", coverFor: from } : {});
  if (invited && onTelegram(store, ctx, name)) queueBreak(store, shift, name, week, ctx);
  return invited;
}

/** Gives a problem's shift to someone else. */
async function give(store: Store, p: Problem, shift: Shift, name: string, ctx: Ctx) {
  const invited = moveShift(store, shift, name, p.who, p.week, ctx);
  p.state = "covered";
  if (p.why === "swap" && invited && onTelegram(store, ctx, p.who)) await ctx.io.group(`${tag(store, p.who)}, you no longer have this shift:\n• ${shiftText(shift)}`);
}

/** Something that's due: a scripted reply, a reminder, or someone who hasn't clocked in. */
export async function runJob(store: Store, j: Job, ctx: Ctx) {
  const script = ctx.bots.get(j.person);
  if (j.do === "ask-off") {
    if (!script) return;
    // The first day from next Thursday that hasn't been asked about.
    const thursday = Date.parse(`${mondayOf(localDay(ctx.now))}T00:00:00Z`) + 10 * DAY;
    const date = [0, 1, 2, 3].map((d) => isoDay(thursday + d * DAY)).find((d) => !store.dayOffs.some((o) => o.person === j.person && o.date === d));
    if (!date) return ctx.io.staff(j.person, "I'm good, thanks!");
    await ctx.io.staff(j.person, `Could I have ${dayText(date)} off, please? It's my sister's birthday.`);
    return askDayOff(store, j.person, date, ctx);
  }
  const w = store.weeks[j.week];
  if (!w) return;
  const theirs = w.shifts.filter((s) => s.person === j.person);

  if (j.do === "clock") {
    const s = theirs.find((x) => startOf(x) + 10 * 60_000 === j.at && x.status !== "out" && !x.coverFor);
    // A real person isn't given a made-up no-show, and an old one (the server was off) isn't news.
    if (s && !(j.person in store.members) && ctx.now.getTime() - j.at < 2 * 3_600_000) await cantWork(store, j.week, s, "no-show", ctx);
    return;
  }

  if (j.do === "late" && j.problem) {
    const p = store.problems.find((x) => x.id === j.problem);
    if (p?.state === "asked" && p.asked === j.person) await escalate(store, p, ctx);
    return;
  }

  if (j.do === "break") {
    const s = theirs.find((x) => x.date === j.date && x.status === "confirmed");
    // Not if the shift moved, or the server was off and it's long past.
    if (!s || ctx.now.getTime() - j.at > 3_600_000) return;
    await ctx.io.group(`🍽️ ${tag(store, j.person)}, it's time for your ${ctx.knowledge.limits.breakMinutes}-minute meal break.`);
    if (script) await ctx.io.staff(j.person, "Thanks, taking it now 👍");
    return;
  }
  const waiting = theirs.filter((s) => s.status === "waiting");
  if (j.do === "remind") {
    if (!waiting.length) return;
    await ctx.io.group(`⏰ ${tag(store, j.person)}, can you work your shifts for ${w.weekLabel}? Your manager needs to know.`, yesNo(store, j.person, `rsvp:${j.week}`));
    if (script === "omar") store.queue.push({ at: ctx.now.getTime() + SOON, do: "reply", person: j.person, week: j.week });
    store.queue.push({ at: ctx.now.getTime() + REMIND, do: "late", person: j.person, week: j.week });
  }
  if (j.do === "late" && waiting.length) {
    const days = waiting.map((s) => dayText(s.date).split(",")[0]);
    await ctx.io.manager(ctx.chatFor(waiting[0].outlet), `⏳ <b>${escapeHtml(j.person)} hasn't replied</b>\n${escapeHtml(waiting[0].outlet)} · ${list(days)}\n\nTo give a shift to someone else, write “Swap ${escapeHtml(first(j.person))} on ${days[0]}”.`);
  }
  if (!script) return;

  if (j.do === "reply") {
    if (!waiting.length) return;
    if (script === "leo") {
      await ctx.io.staff(j.person, "Sorry, I won't be available that week.");
      for (let d = 0; d < 7; d++) store.out.push({ person: j.person, date: isoDay(Date.parse(`${j.week}T00:00:00Z`) + d * DAY) });
    } else await ctx.io.staff(j.person, { nora: "Yes, I can work all of these 👍", tessa: "Yes, that works for me!", omar: "Sorry, only just saw this! Yes, I can work these." }[script]);
    await answerInvite(store, j.week, j.person, script !== "leo", ctx);
    if (script === "tessa") store.queue.push({ at: ctx.now.getTime() + 120_000, do: "cancel", person: j.person, week: j.week });
    if (script === "omar") store.queue.push({ at: ctx.now.getTime() + SWAP_ASK, do: "ask-swap", person: j.person, week: j.week });
  }

  if (j.do === "ask-swap") {
    const ahead = theirs.filter((s) => s.status === "confirmed" && startsIn(s, ctx.now) > 0);
    // For the demo: a shift Nora can take, if there is one.
    const s = ahead.find((x) => candidates(store, { shift: x, who: j.person, tried: [], week: j.week }, ctx.knowledge).some((c) => ctx.bots.get(c.person.name) === "nora")) ?? ahead[0];
    if (!s) return;
    await ctx.io.staff(j.person, `Could someone take my shift on ${dayText(s.date)}? I've got a family thing.`);
    return offerShift(store, j.person, s.date, ctx);
  }

  if (j.do === "take") {
    const t = store.trades.find((x) => x.id === j.problem);
    if (t?.state !== "offered") return;
    await ctx.io.staff(j.person, "I can take it 🙋");
    await takeTrade(store, t, j.person, ctx);
  }

  if (j.do === "cancel") {
    const ahead = theirs.filter((s) => s.status === "confirmed" && startsIn(s, ctx.now) > 0);
    // For the demo: a shift Nora can cover, if there is one.
    const s = ahead.find((x) => candidates(store, { shift: x, who: j.person, tried: [], week: j.week }, ctx.knowledge).some((c) => ctx.bots.get(c.person.name) === "nora")) ?? ahead[0];
    if (!s) return;
    await ctx.io.staff(j.person, `Really sorry, something came up. I can't make ${dayText(s.date)} any more.`);
    await cantWork(store, j.week, s, "cancelled", ctx);
  }

  if (j.do === "cover") {
    const p = store.problems.find((x) => x.id === j.problem);
    if (!p || p.state !== "asked" || p.asked !== j.person) return;
    const yes = script === "nora";
    await ctx.io.staff(j.person, yes ? `Yes, I can cover ${dayText(p.shift.date)} 👍` : "Sorry, I can't cover that one.");
    await answerCover(store, p, yes, ctx);
  }
}

/** The manager tapped a name, or "I'll sort it myself". Returns the short notice Telegram shows on the tap. */
export async function chooseCover(store: Store, id: string, choice: string, ctx: Ctx): Promise<string> {
  const p = store.problems.find((x) => x.id === id);
  if (!p) return "That schedule was replaced.";
  if (!mine(ctx, p.shift.outlet)) return "Another manager looks after this outlet.";
  const close = (line: string) => (p.messageId ? ctx.io.editManager(p.chat, p.messageId, `${p.text}\n\n${line}`) : Promise.resolve());
  if (p.state === "call" && (choice === "called" || choice === "next")) {
    const name = p.asked!;
    if (choice === "next") {
      p.tried.push(name);
      await close(`Asking someone else.`);
      await tellManager(store, p, ctx, `${escapeHtml(first(name))} didn't pick up.\n\n`);
      return "Here's who else can cover.";
    }
    const shift = store.weeks[p.week]?.shifts.find((s) => sameShift(s, p.shift) && s.person === p.who && (s.status === "out" || p.why === "swap"));
    if (!shift) {
      p.state = "manual";
      await close("This shift has changed since.");
      return "This shift has changed since.";
    }
    await give(store, p, shift, name, ctx);
    await close(`✅ ${escapeHtml(first(name))} is covering it.`);
    if (onTelegram(store, ctx, name)) await ctx.io.group(`✅ ${tag(store, name)}, thanks for covering:\n${about(shift)}`);
    return `${first(name)} has the shift.`;
  }
  if (p.state !== "open" && !(p.state === "call" && choice === "me")) return p.state === "asked" ? `Waiting for ${first(p.asked!)} to reply.` : p.state === "call" ? `Call ${first(p.asked!)}, then tap what they said.` : "This one is already sorted.";
  if (choice === "me") {
    p.state = "manual";
    await close(p.why === "swap" ? `${escapeHtml(first(p.who))} keeps this shift.` : "👍 You're sorting this one.");
    return p.why === "swap" ? "Nothing changed." : "OK, it's yours.";
  }
  const name = p.options[Number(choice)];
  if (!name || !candidates(store, p, ctx.knowledge).some((c) => c.person.name === name)) {
    await close("Their shifts changed. See the new message.");
    await tellManager(store, p, ctx);
    return `${name ? first(name) : "That person"} can't cover it any more.`;
  }
  const shift = store.weeks[p.week].shifts.find((s) => sameShift(s, p.shift) && s.person === p.who);
  if (p.why === "swap" && !shift) {
    p.state = "manual";
    await close("This shift has changed since.");
    return "This shift has changed since.";
  }
  // Nobody has been told about the shift yet, or the new person can't be asked here: the manager's word is enough.
  if (p.why === "swap" && (!shift!.status || !onTelegram(store, ctx, name))) {
    const tell = shift!.status ? ` Please tell ${escapeHtml(first(name))}: they aren't on Telegram.` : "";
    await give(store, p, shift!, name, ctx);
    await close(`✅ ${escapeHtml(name)} has this shift now.${tell}`);
    return `${first(name)} has the shift.`;
  }
  await ctx.io.group(`🙏 ${tag(store, name)}, can you cover this shift?\n${about(p.shift)}`, yesNo(store, name, `ans:${p.id}`));
  p.state = "asked";
  p.asked = name;
  // Omar never answers a cover request, so the demo shows the call.
  if (ctx.bots.has(name) && ctx.bots.get(name) !== "omar") store.queue.push({ at: ctx.now.getTime() + SOON, do: "cover", person: name, week: p.week, problem: p.id });
  else store.queue.push({ at: ctx.now.getTime() + ESCALATE, do: "late", person: name, week: p.week, problem: p.id });
  await close(`⏳ Asked ${escapeHtml(first(name))}.`);
  return `Asked ${first(name)}.`;
}

// ───────── From KoreFi: the dashboard and the chat ─────────

/** One shift in a week, as the browser names it. */
export type ShiftRef = Same & { person: string | null };
const findRef = (store: Store, week: string, r: ShiftRef) => store.weeks[week]?.shifts.find((s) => sameShift(s, r) && s.person === r.person);
const isOver = (s: Shift, now: Date) => startsIn(s, now) + s.end - s.start <= 0;
/** The cover (or swap) already under way for a shift. */
const problemFor = (store: Store, week: string, s: Shift) => store.problems.filter((p) => p.week === week && p.who === s.person && sameShift(p.shift, s) && p.state !== "covered" && (p.why === "swap") === (s.status !== "out")).at(-1);
export const askedFor = (store: Store, week: string, s: Shift) => {
  const p = problemFor(store, week, s);
  return p?.state === "asked" || p?.state === "call" ? p.asked : undefined;
};
const CHANGED = "This shift has changed since. Look at the schedule again.";

/** `ask`: they get a Telegram message and can say no. Otherwise choosing them gives them the shift. */
/** `chance`: 0–1, how likely they are to say yes and turn up. */
export type CoverOption = { name: string; outlet: string; hours: number; said: string; chance: number; ask: boolean; telegram: boolean };
export function coverOptions(store: Store, week: string, ref: ShiftRef, ctx: Pick<Ctx, "knowledge" | "bots">): CoverOption[] {
  const shift = findRef(store, week, ref);
  if (!shift) return [];
  return candidates(store, { shift, who: shift.person ?? "", tried: problemFor(store, week, shift)?.tried ?? [], week }, ctx.knowledge)
    .slice(0, 5)
    .map(({ person, hours }) => {
      const telegram = ctx.bots.has(person.name) || person.name in store.members;
      return { name: person.name, outlet: person.outlet, hours: Math.round(hours), said: said(person), chance: reliability(person.record), ask: telegram && !!shift.person && !!shift.status, telegram };
    });
}

/** Asks someone to take a shift, or gives it to them if they can't be asked here. Returns what happened. */
export async function takeShift(store: Store, week: string, ref: ShiftRef, name: string, ctx: Ctx): Promise<string> {
  const shift = findRef(store, week, ref);
  if (!shift) return CHANGED;
  if (isOver(shift, ctx.now)) return "This shift is over.";
  const before = problemFor(store, week, shift);
  if (before?.state === "asked") return `Waiting for ${first(before.asked!)} to reply.`;
  if (before?.state === "call") before.tried.push(before.asked!);
  if (!candidates(store, { shift, who: shift.person ?? "", tried: before?.tried ?? [], week }, ctx.knowledge).some((c) => c.person.name === name)) return `${first(name)} can't take this shift within the rules.`;
  if (!shift.person) {
    shift.person = name;
    return `${first(name)} has the shift.`;
  }
  const p = before ?? newProblem(store, week, shift, shift.status === "out" ? "declined" : "swap", ctx.chatFor(shift.outlet));
  p.text ??= `${HEAD[p.why](escapeHtml(p.who))}\n${about(p.shift)}`;
  p.state = "open";
  // Added at the end: the buttons already in Telegram go by position.
  if (!p.options.includes(name)) p.options.push(name);
  if (p.why === "swap" || onTelegram(store, ctx, name)) return chooseCover(store, p.id, String(p.options.indexOf(name)), ctx);
  await give(store, p, shift, name, ctx);
  if (p.messageId) await ctx.io.editManager(p.chat, p.messageId, `${p.text}\n\n✅ ${escapeHtml(name)} has this shift now.`);
  return `${first(name)} has the shift. They aren't on Telegram, so let them know.`;
}

export async function markOut(store: Store, week: string, ref: ShiftRef, ctx: Ctx): Promise<string> {
  const shift = findRef(store, week, ref);
  if (!shift?.person) return CHANGED;
  if (shift.status === "out") return `${first(shift.person)} is already marked as can't work.`;
  if (isOver(shift, ctx.now)) return "This shift is over.";
  await cantWork(store, week, shift, "declined", ctx);
  return `${first(shift.person)} is marked as can't work. Choose who covers.`;
}

/** Who an invite would go to: staff on Telegram with a shift ahead they haven't been asked about. */
export const toInvite = (store: Store, week: string, onTg: string[], now: Date) => onTg.filter((n) => store.weeks[week]?.shifts.some((s) => s.person === n && !s.status && startsIn(s, now) > 0));

// ───────── What a manager writes ─────────

/** The shift a manager means by a name and a day, or what to tell them instead. `date` null: they didn't say. */
function findShift(store: Store, who: string, date: string | null, ctx: Ctx): { week: string; shift: Shift } | string {
  const weeks = Object.values(store.weeks).filter((w) => !date || w.weekStart === mondayOf(date));
  if (!weeks.length) return date ? `There's no schedule for ${dayText(date)} yet.` : "There's no schedule yet.";
  const named = (n: string) => n.toLowerCase() === who || first(n).toLowerCase() === who;
  const people = new Map(weeks.flatMap((w) => w.people.filter((p) => named(p.name)).map((p) => [p.name, p] as const)));
  if (!people.size) return `I can't find “${escapeHtml(who)}” in the staff list. Use the name on the schedule.`;
  const ours = [...people.values()].filter((p) => mine(ctx, p.outlet));
  if (!ours.length) {
    const p = [...people.values()][0];
    return `${escapeHtml(p.name)} works at ${escapeHtml(p.outlet)}, which ${escapeHtml(ctx.knowledge.managers.find((m) => m.id === managerOf(ctx.knowledge, p.outlet))?.name ?? "another manager")} looks after.`;
  }
  const on = weeks.flatMap((w) => w.shifts.filter((s) => ours.some((p) => p.name === s.person) && (date ? s.date === date : startsIn(s, ctx.now) > 0)).map((shift) => ({ week: w.weekStart, shift })));
  const name = ours.length === 1 ? ours[0].name : first(ours[0].name);
  if (!on.length) return date ? `${ours.length === 1 ? `${escapeHtml(name)} isn't` : `No one called ${escapeHtml(name)} is`} scheduled on ${dayText(date)}.` : `${escapeHtml(name)} has no shifts coming up.`;
  if (new Set(on.map((x) => x.shift.person)).size > 1) return `Which ${escapeHtml(first(name))}? Send the full name: ${escapeHtml(list([...new Set(on.map((x) => `${x.shift.person} (${x.shift.outlet})`))]))}.`;
  if (on.length > 1) return `Which day? ${escapeHtml(first(name))} works ${list(on.map((x) => dayText(x.shift.date)))}.`;
  return on[0];
}

/** "Tessa is sick Tuesday" */
export async function sickCall(store: Store, call: { who: string; date: string }, ctx: Ctx): Promise<void> {
  const f = findShift(store, call.who, call.date, ctx);
  if (typeof f === "string") return void (await ctx.io.manager(ctx.chat, f));
  const open = store.problems.find((p) => p.who === f.shift.person && sameShift(p.shift, f.shift) && p.why !== "swap" && p.state !== "covered");
  if (f.shift.status === "out" && open) return open.state === "asked" || open.state === "call" ? void (await ctx.io.manager(ctx.chat, `I'm already waiting for ${escapeHtml(first(open.asked!))} to reply about that shift.`)) : tellManager(store, Object.assign(open, { chat: ctx.chat }), ctx);
  return cantWork(store, f.week, f.shift, "sick", ctx, ctx.chat);
}

/** "Swap Tessa on Wednesday" */
export async function swapShift(store: Store, call: { who: string; date: string | null }, ctx: Ctx): Promise<void> {
  const f = findShift(store, call.who, call.date, ctx);
  if (typeof f === "string") return void (await ctx.io.manager(ctx.chat, f));
  if (f.shift.status === "out") return sickCall(store, { who: f.shift.person!.toLowerCase(), date: f.shift.date }, ctx);
  await tellManager(store, newProblem(store, f.week, f.shift, "swap", ctx.chat), ctx);
}

/** "Who hasn't clocked in?" */
export async function clockReport(store: Store, ctx: Ctx): Promise<void> {
  const say = async (html: string) => void (await ctx.io.manager(ctx.chat, html));
  const today = localDay(ctx.now);
  const w = store.weeks[mondayOf(today)];
  if (!w) return say("There's no schedule for today. To make one, set the agent's Build Schedule step to “This week” and run it.");
  const started = w.shifts.filter((s) => s.date === today && mine(ctx, s.outlet) && startOf(s) <= ctx.now.getTime());
  if (!started.length) return say("No shifts have started yet today.");
  // Today's no-show, if their shift has started and nobody has been told yet.
  const job = store.queue.find((j) => j.do === "clock" && started.some((s) => s.person === j.person && startOf(s) + 10 * 60_000 === j.at && s.status !== "out" && !s.coverFor));
  if (job && !(job.person in store.members)) {
    store.queue = store.queue.filter((j) => j !== job);
    const s = started.find((x) => x.person === job.person)!;
    return cantWork(store, w.weekStart, s, "no-show", ctx, ctx.chat);
  }
  const missing = store.problems.filter((p) => p.why === "no-show" && p.shift.date === today && mine(ctx, p.shift.outlet));
  return say(missing.length ? missing.map((p) => `🕒 ${escapeHtml(p.who)} didn't clock in at ${escapeHtml(p.shift.outlet)}. ${p.state === "covered" ? "The shift is covered." : p.state === "asked" ? `Waiting for ${escapeHtml(first(p.asked!))} to reply.` : p.state === "call" ? `${escapeHtml(first(p.asked!))} hasn't replied. Call them.` : "It isn't covered yet."}`).join("\n") : `✅ Everyone has clocked in: ${started.filter((s) => s.person && s.status !== "out").length} people so far today.`);
}

// ───────── Days off ─────────

/** "Any time off?": asks the staff group. */
export async function askTimeOff(store: Store, ctx: Ctx): Promise<void> {
  await ctx.io.group("📅 Does anyone need a day off? Write it here, like “Can I have Friday off?”");
  const omar = [...ctx.bots].find(([, id]) => id === "omar")?.[0];
  if (omar) store.queue.push({ at: ctx.now.getTime() + SOON, do: "ask-off", person: omar, week: "" });
  await ctx.io.manager(ctx.chat, "Asked in the staff group. I'll send you any requests.");
}

const shiftOn = (store: Store, person: string, date: string) => store.weeks[mondayOf(date)]?.shifts.find((s) => s.person === person && s.date === date && s.status !== "out");

async function askDayOff(store: Store, person: string, date: string, ctx: Ctx) {
  const shift = shiftOn(store, person, date);
  const outlet = Object.values(store.weeks).flatMap((w) => w.people).find((p) => p.name === person)?.outlet;
  const o: DayOff = { id: String(store.nextId++), chat: outlet ? ctx.chatFor(outlet) : ctx.chat, person, date, state: "open", text: `🌴 <b>${escapeHtml(person)} wants ${dayText(date)} off</b>\n${shift ? `They have a shift that day: ${shiftText(shift)}. If you approve, I'll help you find cover.` : "They have no shift that day. The next schedule will work around it."}` };
  store.dayOffs.push(o);
  o.messageId = await ctx.io.manager(o.chat, o.text, [[{ text: "Approve", data: `off:${o.id}:y` }, { text: "Decline", data: `off:${o.id}:n` }]]);
}

export async function decideDayOff(store: Store, id: string, yes: boolean, ctx: Ctx): Promise<string> {
  const o = store.dayOffs.find((x) => x.id === id);
  if (!o) return "That request is too old.";
  if (o.state !== "open") return "You've already answered this one.";
  o.state = yes ? "yes" : "no";
  if (o.messageId) await ctx.io.editManager(o.chat, o.messageId, `${o.text}\n\n${yes ? "✅ Approved" : "Declined"}`);
  await ctx.io.group(`${tag(store, o.person)}, ${yes ? `your day off on ${dayText(o.date)} is approved 🌴` : `sorry, ${dayText(o.date)} off isn't possible.`}`);
  const shift = yes && shiftOn(store, o.person, o.date);
  if (shift) await cantWork(store, mondayOf(o.date), shift, "day off", ctx, o.chat);
  return yes ? "Approved." : "Declined.";
}

// ───────── Real people, in the staff group ─────────

const memberName = (store: Store, user: number) => Object.keys(store.members).find((n) => store.members[n] === user);

export async function staffSays(store: Store, user: number, m: StaffSays, ctx: Ctx): Promise<void> {
  if (m.do === "join") {
    const person = Object.values(store.weeks).flatMap((w) => w.people).find((p) => p.name.toLowerCase() === m.name.toLowerCase());
    if (!person) return ctx.io.group(store.latest ? `I can't find “${escapeHtml(m.name)}” in the staff list.` : "There's no schedule yet. Try again once the Schedule agent has run.");
    const taken = ctx.bots.has(person.name) || (person.name in store.members && store.members[person.name] !== user);
    if (taken) return ctx.io.group(`Someone else is already ${escapeHtml(person.name)}. Pick another name from the schedule.`);
    const was = memberName(store, user);
    if (was) delete store.members[was];
    store.members[person.name] = user;
    return ctx.io.group(`👋 Hi ${tag(store, person.name)}! You'll get your shifts at ${escapeHtml(person.outlet)} here.`);
  }
  const name = memberName(store, user);
  if (!name) return ctx.io.group("Tell me who you are first, like “I'm Nina Cruz”. Use a name from the schedule.");
  if (m.do === "swap") {
    if (!m.date) return ctx.io.group(`${tag(store, name)}, which day? For example, “Can someone take my Friday?”`);
    return offerShift(store, name, m.date, ctx);
  }
  if (m.do === "day-off") {
    if (!m.date) return ctx.io.group(`${tag(store, name)}, which day? For example, “Can I have Friday off?”`);
    const before = store.dayOffs.find((o) => o.person === name && o.date === m.date);
    if (before) return ctx.io.group(`${tag(store, name)}, ${before.state === "open" ? "your manager hasn't answered that one yet." : before.state === "yes" ? "you already have that day off." : "your manager said no to that day."}`);
    await askDayOff(store, name, m.date, ctx);
    return ctx.io.group(`${tag(store, name)}, I've asked your manager about ${dayText(m.date)}.`);
  }
  const shift = shiftOn(store, name, m.date);
  if (!shift) return ctx.io.group(`${tag(store, name)}, you don't have a shift on ${dayText(m.date)}.`);
  await cantWork(store, mondayOf(m.date), shift, m.sick ? "sick" : "cancelled", ctx);
  return ctx.io.group(`Thanks for saying, ${tag(store, name)}. I've told your manager.${m.sick ? " Get well soon!" : ""}`);
}

/** Yes or No under an invite. `line` goes on the message, so it can't be answered twice. */
export async function staffTap(store: Store, kind: "rsvp" | "ans", id: string, invited: number, yes: boolean, user: number, ctx: Ctx): Promise<{ notice: string; line?: string }> {
  const name = memberName(store, invited);
  if (user !== invited) return { notice: `This is for ${name ? first(name) : "someone else"}.` };
  if (!name) return { notice: "Tell me who you are first, like “I'm Nina Cruz”." };
  const line = `${yes ? "✅" : "❌"} ${escapeHtml(first(name))} said ${yes ? "yes" : "no"}.`;
  if (kind === "rsvp") return (await answerInvite(store, id, name, yes, ctx)) ? { notice: "Thanks! Your manager can see your answer.", line } : { notice: "You've already answered, or the schedule changed." };
  const p = store.problems.find((x) => x.id === id);
  if ((p?.state !== "asked" && p?.state !== "call") || p.asked !== name) return { notice: "This shift is already sorted." };
  await answerCover(store, p, yes, ctx);
  return { notice: yes ? "Thanks! The shift is yours." : "OK, thanks for replying.", line };
}

// ───────── Swaps staff ask for ─────────

/** The shift as it is now, if `from` still has it. */
const tradeShift = (store: Store, t: Trade) => store.weeks[t.week]?.shifts.find((s) => sameShift(s, t.shift) && s.person === t.from && s.status !== "out");

/** "Can someone take my Friday?": offered in the staff group to those who can work it. */
async function offerShift(store: Store, name: string, date: string, ctx: Ctx): Promise<void> {
  const shift = shiftOn(store, name, date);
  if (!shift) return ctx.io.group(`${tag(store, name)}, you don't have a shift on ${dayText(date)}.`);
  if (startsIn(shift, ctx.now) <= 0) return ctx.io.group(`${tag(store, name)}, that shift has started. Tell your manager instead.`);
  if (store.trades.some((t) => t.from === name && sameShift(t.shift, shift) && (t.state === "offered" || t.state === "approve"))) return ctx.io.group(`${tag(store, name)}, that shift is already up for swap.`);
  const week = mondayOf(date);
  const can = candidates(store, { shift, who: name, tried: [], week }, ctx.knowledge).filter((c) => onTelegram(store, ctx, c.person.name)).slice(0, 5);
  if (!can.length) return ctx.io.group(`${tag(store, name)}, nobody here can take that shift within the rules. Ask your manager.`);
  const t: Trade = { id: String(store.nextId++), chat: ctx.chatFor(shift.outlet), week, shift: { ...shift }, from: name, state: "offered" };
  store.trades.push(t);
  await ctx.io.group(`🔁 ${tag(store, name)} is looking for someone to take this shift:\n${about(shift)}\n\n${list(can.map((c) => tag(store, c.person.name)))}, can ${can.length > 1 ? "one of you" : "you"} take it? Your manager approves it.`, [[{ text: "I'll take it", data: `take:${t.id}` }]]);
  const nora = can.find((c) => ctx.bots.get(c.person.name) === "nora");
  if (nora) store.queue.push({ at: ctx.now.getTime() + SOON, do: "take", person: nora.person.name, week, problem: t.id });
}

/** Someone says they'll take it: the manager is asked to approve. */
async function takeTrade(store: Store, t: Trade, name: string, ctx: Ctx): Promise<{ ok: boolean; notice: string }> {
  if (t.state !== "offered") return { ok: false, notice: t.taker ? `${first(t.taker)} already offered to take it.` : "This one is already sorted." };
  if (name === t.from) return { ok: false, notice: "That's your own shift." };
  const shift = tradeShift(store, t);
  if (!shift) {
    t.state = "no";
    return { ok: false, notice: "This shift has changed since." };
  }
  const c = candidates(store, { shift, who: t.from, tried: [], week: t.week }, ctx.knowledge).find((x) => x.person.name === name);
  if (!c) return { ok: false, notice: "You can't take this one within the rules." };
  t.taker = name;
  t.state = "approve";
  t.text = `🔁 <b>${escapeHtml(t.from)} wants to give away a shift</b>\n${about(shift)}\n\n${escapeHtml(name)} offered to take it (${[said(c.person), `${Math.round(c.hours)} h that week`].filter(Boolean).join(", ")}).`;
  t.messageId = await ctx.io.manager(t.chat, t.text, [[{ text: `Approve: ${first(name)} takes it`, data: `trade:${t.id}:y` }], [{ text: `Decline: ${first(t.from)} keeps it`, data: `trade:${t.id}:n` }]]);
  await ctx.io.group(`${tag(store, name)}, thanks! I've asked your manager to approve it.`);
  return { ok: true, notice: "Thanks! Your manager will approve it." };
}

/** "I'll take it" under an offer, from a real person. */
export async function staffTake(store: Store, id: string, user: number, ctx: Ctx): Promise<{ notice: string; line?: string }> {
  const name = memberName(store, user);
  if (!name) return { notice: "Tell me who you are first, like “I'm Nina Cruz”." };
  const t = store.trades.find((x) => x.id === id);
  if (!t) return { notice: "That schedule was replaced." };
  const r = await takeTrade(store, t, name, ctx);
  return { notice: r.notice, line: r.ok ? `🙋 ${escapeHtml(first(name))} offered to take it.` : undefined };
}

/** The manager approves or declines a swap. */
export async function decideTrade(store: Store, id: string, yes: boolean, ctx: Ctx): Promise<string> {
  const t = store.trades.find((x) => x.id === id);
  if (!t) return "That request is too old.";
  if (!mine(ctx, t.shift.outlet)) return "Another manager looks after this outlet.";
  if (t.state !== "approve") return "You've already answered this one.";
  const close = (line: string) => (t.messageId ? ctx.io.editManager(t.chat, t.messageId, `${t.text}\n\n${line}`) : Promise.resolve());
  const taker = t.taker!;
  const shift = tradeShift(store, t);
  if (yes && (!shift || !candidates(store, { shift, who: t.from, tried: [], week: t.week }, ctx.knowledge).some((c) => c.person.name === taker))) {
    t.state = "no";
    await close("Their shifts changed since, so nothing moved.");
    await ctx.io.group(`${tag(store, t.from)}, ${tag(store, taker)}: the swap can't go ahead any more. ${escapeHtml(first(t.from))} keeps ${shiftText(t.shift)}.`);
    return "Their shifts changed since.";
  }
  t.state = yes ? "done" : "no";
  if (yes) moveShift(store, shift!, taker, t.from, t.week, ctx);
  await close(yes ? `✅ Approved. ${escapeHtml(taker)} has this shift now.` : `Declined. ${escapeHtml(t.from)} keeps this shift.`);
  await ctx.io.group(yes ? `✅ ${tag(store, t.from)}, ${tag(store, taker)}: the swap is approved. ${escapeHtml(first(taker))} works ${shiftText(t.shift)} now.` : `${tag(store, t.from)}, ${tag(store, taker)}: your manager said no to this swap, so ${escapeHtml(first(t.from))} keeps ${shiftText(t.shift)}.`);
  return yes ? "Approved." : "Declined.";
}

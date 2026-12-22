// Inviting staff to their shifts, and what the manager does when someone can't work. The rules only: it works on a
// `Store` and talks through `Io`, so it can be tested without Telegram or Supabase (server/invites connects the two).
//
//   Invite staff → each person accepts, declines, or accepts and cancels later.
//   Can't work (declined, cancelled, or the manager texts "Tessa is sick Tuesday") → the manager gets who can cover,
//   and taps a name. Only then is that person asked. A yes fills the shift; a no brings back the names that are left.
//
// Nobody answers a cover request → the manager is told to call them, with their number.
//   Staff can offer a shift ("Can someone take my Friday?") → a colleague who can work it takes it → the manager approves.
//   Everyone invited gets a heads-up before each shift. Long shifts get a meal-break reminder. People with a second job are never asked to cover.
//
// From the Staff guide (My restaurant): whoever opens an outlet gets the opening checklist when their shift starts, and the
// manager hears what wasn't done, or that nobody confirmed it. Managers are reminded of monthly upkeep on its day. Staff
// questions ("How do we make a matcha latte?") are answered from the guide by `ctx.answer` (server/staffGuide).
//
// Managers can also swap a shift, see who hasn't clocked in and approve days off. Staff are played by bots
// (lib/moncafe/demoStaff), whose replies are scripted: queued here, sent by the tick. Real people can join in the staff
// group and reply with buttons.

import type { Insight } from "./insights";
import type { DemoStaffId } from "../demoStaff";
import { ROLES, followUpOn, timeText, type FollowUpKey, type Knowledge } from "../knowledge";
import { DAY, isoDay } from "../time";
import { noShows, startOf } from "./clockins";
import { restaurantName } from "./org";
import { localDay, type StaffSays } from "./phrases";
import { readReply, type Free } from "./replies";
import type { Candidate, Judgment } from "./judgment";
import { MAX_RIDE_MILES, rideBetween } from "./travel";
import type { WhatsApp } from "./whatsapp";
import type { FileKind } from "./files";
import type { OrderJob, StockCheck } from "./ordering";
import type { CountJob, StockCount } from "./inventory";
import type { StockSetup } from "./stocksetup";
import { canWork, dayText, hoursOf, mondayOf, reliability, shiftText, type Person, type Schedule, type Shift } from "./schedule";
import { escapeHtml, type Button } from "./telegram";

export type SavedWeek = Pick<Schedule, "weekStart" | "weekLabel" | "target" | "totals" | "outlets" | "shifts" | "people" | "problems" | "busy"> & { /** What the run's Find Insights step found, in its order. */ insights?: Insight[] };
type Why = "declined" | "cancelled" | "sick" | "no-show" | "day off" | "swap";
/** A shift whose person can't work it (or is being swapped). `asked`: who has been invited to cover and hasn't answered. `chat`: the manager's. */
/** `call`: `asked` didn't reply, and the manager was told to phone them. */
export type Problem = { id: string; chat: string; week: string; shift: Shift; who: string; why: Why; tried: string[]; asked?: string; state: "open" | "asked" | "call" | "covered" | "manual"; messageId?: number; text?: string; options: string[]; /** Auto-chase: `asked` didn't reply and was phoned. */ called?: boolean; /** Auto-chase: what happened so far, one line each, on its one message. */ log?: string[]; /** The manager's notes applied to who to ask (server/judgment), worked out once. */ judged?: Judgment; /** Auto-chase this one whatever week it is (a simulated late arrival). */ chase?: boolean; /** What the person said when they couldn't work it (their reason, when else they're free), as HTML lines for the manager. */ note?: string };
/** `problem`: a Problem's id, a Trade's for "take", or a Checklist's for "open-…". `date`: the day, for "soon", "break", "open" and "upkeep". */
/** The stock-… and deliver-… jobs are the Ordering agent's (server/ordering), run by server/invites. */
export type Job = { at: number; do: "reply" | "cancel" | "cover" | "remind" | "late" | "clock" | "ask-off" | "soon" | "break" | "ask-swap" | "take" | "open" | "open-check" | "open-reply" | "upkeep" | "late-ask" | "late-call" | "late-out" | "late-in" | OrderJob | CountJob; person: string; week: string; problem?: string; date?: string; outlet?: string; /** A scripted count reply's stage (server/inventory). */ step?: number };
/** The opening checklist sent to whoever opens an outlet. `missed`: the task numbers they said weren't done. */
export type Checklist = { id: string; outlet: string; date: string; person: string; state: "sent" | "done"; missed: number[] };
/** Someone offering their shift to a colleague: `offered` in the staff group, `approve` once `taker` said yes, then the manager decides. */
export type Trade = { id: string; chat: string; week: string; shift: Shift; from: string; taker?: string; state: "offered" | "approve" | "done" | "no"; messageId?: number; text?: string };
export type DayOff = { id: string; chat: string; person: string; date: string; state: "open" | "yes" | "no"; messageId?: number; text: string };
/**
 * Someone whose shift started and who hasn't clocked in. +5 min: they're texted (on my way ~10 / ~20 / can't come).
 * An ETA: the manager gets one quiet line, and no cover is chased. "Can't come": cover is chased now. +15 min with no
 * reply: they're phoned. +20: a no-show, cover is chased, and the manager gets the whole timeline.
 * `at`: when the ladder started (the +5 minute mark). `speed`: shift minutes per real minute (10 when simulated).
 */
export type Late = { id: string; week: string; shift: Shift; person: string; chat: string; state: "asked" | "called" | "eta" | "here" | "out"; at: number; speed: number; sim?: boolean; eta?: number; log: string[]; messageId?: number };
/** `members`: real people who joined in the staff group, and their Telegram id. `stock`: the Ordering agent's stock checks (server/ordering). */
export type Store = { dayOffs: DayOff[]; members: Record<string, number>; latest: string | null; weeks: Record<string, SavedWeek>; out: { person: string; date: string }[]; problems: Problem[]; queue: Job[]; trades: Trade[]; nextId: number; wa?: WhatsApp; checklists?: Checklist[]; stock?: StockCheck[]; /** The Inventory agent's stock counts (server/inventory). */ inventory?: StockCount[]; /** The Inventory agent asking the manager for the stock list in chat (server/stocksetup). */ stockSetup?: StockSetup; /** A file the Auto ordering agent asked the owner for (server/ordering), until it comes. */ fileAsk?: { kind: FileKind; at: number }; /** Schedule agent 2: cover is chased without the manager (ask the next person, call, move on), for `week`. `callAfter`: ms. */ autoChase?: { week: string; callAfter: number }; /** Schedule agent 2: when staff said they could work other shifts. Cover looks at these people first, whatever their Staff sheet days and hours say. */ free?: (Free & { person: string; week: string })[]; /** Late-arrival ladder (Schedule agent 2): people whose shift started without them, and what's been done. */ lates?: Late[]; /** How late each person was, by day: minutes, or null for a no-show. Kept across weeks: it's their record, not sick days. */ lateness?: Record<string, { date: string; minutes: number | null }[]>; /** Who was just asked "which shift?" or "any other shift?", and when: their next free-text reply is about that. */ followUp?: Record<string, number>; /** Schedule agent 2's demo, for `week`: the staff bots never answer by themselves. Invites (to `only`) and cover asks go to each bot's private chat with buttons, which the presenter taps. */ handsOn?: { week: string; only: string[]; /** The chat that tapped Invite staff: the demo's manager messages go there. */ chat?: string } };
/** Schedule agent 2's hands-on demo is on for this week: no scripted bot replies. */
export const handsOn = (store: Store, week: string) => store.handsOn?.week === week;
/** Of `names`, who has been sent this week's shifts. */
export const invitedNames = (store: Store, week: string, names: string[]) => names.filter((n) => store.weeks[week]?.shifts.some((s) => s.person === n && s.status));
export const emptyStore = (): Store => ({ dayOffs: [], members: {}, latest: null, weeks: {}, out: [], problems: [], queue: [], trades: [], nextId: 1, checklists: [] });

export type Io = {
  /** To a manager's chat. Returns the message's id. */
  manager: (chat: string, html: string, buttons?: Button[][]) => Promise<number>;
  /** `buttons`: the message keeps these (left out: none). */
  editManager: (chat: string, messageId: number, html: string, buttons?: Button[][]) => Promise<void>;
  /** KoreFi, in the staff group. */
  group: (html: string, buttons?: Button[][]) => Promise<void>;
  /** A staff member's own bot, in the staff group. */
  staff: (person: string, text: string) => Promise<void>;
  /** A message in a staff bot's private chat (the presenter plays them): its id; null when nobody has pressed Start there. */
  dm?: (person: string, html: string, buttons?: Button[][]) => Promise<number | null>;
  /** Phones someone and reads `say` (Twilio Voice). Returns how it went, for the manager ("+1 312…, ringing"). Unset: no phone line. */
  call?: (person: string, phone: string | undefined, say: string) => Promise<string>;
};
/**
 * `bots`: staff played by bots, by name, and which script they follow. `chat`: where this came from (the owner's chat
 * for anything that starts by itself). `boss`: set in a manager's own chat, where only their outlets can be changed.
 */
export type Ctx = { knowledge: Knowledge; bots: Map<string, DemoStaffId>; now: Date; chat: string; boss?: string; /** From the phone app: only these outlets can be changed. Unset: all. */ outlets?: string[]; chatFor: (outlet: string) => string; io: Io; /** A staff question answered from the Staff guide; null when it isn't about work. Unset: questions are left alone. */ answer?: (question: string) => Promise<string | null>; /** The manager's notes on their team, applied to who to ask to cover (server/judgment). Unset: the rules' own order. */ judge?: (shift: string, people: Candidate[]) => Promise<Judgment | null> };

export const first = (name: string) => name.split(" ")[0];
export const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Minutes from now until a shift starts (below 0: it has started). */
const startsIn = (s: Shift, now: Date) => (Date.parse(`${s.date}T00:00:00Z`) - Date.parse(`${localDay(now)}T00:00:00Z`)) / 60_000 + s.start - now.getHours() * 60 - now.getMinutes();
const inText = (min: number) => (min <= 0 ? "It has already started" : min < 90 ? `Starts in ${Math.round(min)} minutes` : min < 36 * 60 ? `Starts in ${Math.round(min / 60)} hours` : `Starts in ${Math.round(min / 1440)} days`);
const managerOf = (k: Knowledge, outlet: string) => k.outlets.find((o) => o.name === outlet)?.managerId;
export const mine = (ctx: Pick<Ctx, "knowledge" | "boss" | "outlets">, outlet: string) => (!ctx.outlets || ctx.outlets.includes(outlet)) && (!ctx.boss || managerOf(ctx.knowledge, outlet) === ctx.boss);
const NOT_YOURS = "Another manager looks after this outlet.";
/** The outlet someone works at, from the newest week they're in. */
export const outletOf = (store: Store, name: string) => Object.keys(store.weeks).sort().reverse().map((w) => store.weeks[w].people.find((p) => p.name === name)?.outlet).find(Boolean);
/** Gets invites in the staff group: a bot, or a real person who joined. */
export const onTelegram = (store: Store, ctx: Ctx, name: string) => ctx.bots.has(name) || name in store.members;
/** A name in the staff group. A real person is notified. */
export const tag =(store: Store, name: string) => (name in store.members ? `<a href="tg://user?id=${store.members[name]}">${escapeHtml(first(name))}</a>` : `<b>${escapeHtml(first(name))}</b>`);
/** Yes and No, for real people. Only the invited person's tap counts (staffTap). */
const yesNo = (store: Store, name: string, data: string): Button[][] | undefined => (name in store.members ? [[{ text: "Yes", data: `${data}:${store.members[name]}:y` }, { text: "No", data: `${data}:${store.members[name]}:n` }]] : undefined);
type Same = Pick<Shift, "date" | "outlet" | "part" | "role">;
const sameShift = (a: Same, b: Same) => a.date === b.date && a.outlet === b.outlet && a.part === b.part && a.role === b.role;

// ───────── Schedules ─────────

/** Keeps the schedule the managers see. Building a week again starts its invites over. `k`: for the week's upkeep reminders. */
export function saveWeek(store: Store, s: SavedWeek, k?: Knowledge) {
  const keep = Object.keys(store.weeks).filter((w) => w !== s.weekStart).sort().slice(-2);
  const { weekStart, weekLabel, target, totals, outlets, shifts, people, problems, busy, insights } = s;
  store.weeks = { ...Object.fromEntries(keep.map((w) => [w, store.weeks[w]])), [weekStart]: { weekStart, weekLabel, target, totals, outlets, shifts, people, problems, busy, insights } };
  store.latest = weekStart;
  const live = (w: string) => w !== weekStart && w in store.weeks;
  store.problems = store.problems.filter((p) => live(p.week));
  store.trades = store.trades.filter((t) => live(t.week));
  store.free = (store.free ?? []).filter((f) => live(f.week));
  store.lates = (store.lates ?? []).filter((l) => live(l.week));
  store.queue = store.queue.filter((j) => live(j.week));
  store.out = store.out.filter((o) => live(mondayOf(o.date)));
  store.dayOffs = store.dayOffs.filter((o) => o.date >= keep[0] || o.date >= weekStart);
  store.checklists = (store.checklists ?? []).filter((c) => live(mondayOf(c.date)));
  // Monthly upkeep due this week, at 8 AM on its day.
  for (let d = 0; d < 7 && k; d++) {
    const date = isoDay(Date.parse(`${weekStart}T00:00:00Z`) + d * DAY);
    const [y, m, day] = date.split("-").map(Number);
    if (upkeepOn(k.upkeep, date).length) store.queue.push({ at: new Date(y, m - 1, day, 8).getTime(), do: "upkeep", person: "", week: weekStart, date });
  }
  // Someone isn't in 5 minutes into their shift: the late-arrival ladder starts.
  for (const x of noShows(shifts)) store.queue.push({ at: startOf(x) + LATE_ASK, do: "late-ask", person: x.person!, week: weekStart });
}

/** The shifts someone has, with any they've been asked to cover. */
const theirs = (store: Store, name: string): Shift[] => [
  ...Object.values(store.weeks).flatMap((w) => w.shifts.filter((s) => s.person === name && s.status !== "out")),
  ...store.problems.filter((p) => (p.state === "asked" || p.state === "call") && p.asked === name).map((p) => p.shift),
];

/** Who could work a shift within the rules, second jobs included: the outlet's own people first, then the most reliable. */
const freeFits = (f: Free, s: Pick<Shift, "date" | "start" | "end">) => (f.any && !f.dates.length ? true : f.dates.includes(s.date)) && (f.from === undefined || s.start >= f.from) && (f.to === undefined || s.end <= f.to);
/** `ride`: dollars there and back from their own outlet (0 there). `volunteer`: they said they're free for it. */
type Option = { person: Person; hours: number; ride: number; volunteer: boolean };
function eligible(store: Store, p: Pick<Problem, "shift" | "who" | "tried" | "week">, k: Knowledge): Option[] {
  const away = (name: string) => [...store.out, ...store.dayOffs.filter((o) => o.state === "yes")].some((o) => o.person === name && o.date === p.shift.date);
  // Someone who said they're free for this shift is checked against the shift rules only, not their Staff sheet days and hours.
  const volunteer = (x: Person) => !!(store.free ?? []).some((f) => f.person === x.name && freeFits(f, p.shift));
  const open = (x: Person): Person => (volunteer(x) ? { ...x, days: [0, 1, 2, 3, 4, 5, 6], from: 0, to: 1440, hours: undefined } : x);
  // Another outlet is fine within a reasonable ride, whoever manages it: the restaurant pays the ride (server/travel).
  const ride = (x: Person) => rideBetween(x.outlet, p.shift.outlet);
  const near = (x: Person) => (ride(x)?.miles ?? Infinity) <= MAX_RIDE_MILES;
  return (store.weeks[p.week]?.people ?? [])
    .filter((x) => x.name !== p.who && !p.tried.includes(x.name) && !away(x.name) && near(x) && canWork(open(x), p.shift, theirs(store, x.name), k.limits))
    .map((person) => ({ person: volunteer(person) ? { ...person, secondJob: false } : person, hours: theirs(store, person.name).filter((s) => mondayOf(s.date) === p.week).reduce((n, s) => n + hoursOf(s), 0), volunteer: volunteer(person), ride: ride(person)?.cost ?? 0 }))
    // Their own store's people first, then the cheapest ride, then the most reliable.
    .sort((a, b) => Number(b.volunteer) - Number(a.volunteer) || Number(b.person.outlet === p.shift.outlet) - Number(a.person.outlet === p.shift.outlet) || a.ride - b.ride || reliability(b.person.record) - reliability(a.person.record) || a.hours - b.hours);
}

/** Who can cover a shift: anyone within the rules, except people with a second job (Staff sheet), who are never asked. */
export const candidates = (store: Store, p: Pick<Problem, "shift" | "who" | "tried" | "week">, k: Knowledge) => eligible(store, p, k).filter((c) => !c.person.secondJob);

/** Someone on the week's staff list. */
const personOf = (store: Store, week: string, name: string) => store.weeks[week]?.people.find((x) => x.name === name);
export const phoneOf = (store: Store, week: string, name: string) => personOf(store, week, name)?.phone;
/** For a cover ask: the shift is at another store, how far, and that the ride is paid. Empty at their own store. */
function rideNote(store: Store, p: Problem, name: string) {
  const home = personOf(store, p.week, name)?.outlet;
  const ride = home && home !== p.shift.outlet ? rideBetween(home, p.shift.outlet) : null;
  return ride?.cost ? `\n🚗 It's at ${escapeHtml(p.shift.outlet)}, about ${Math.round(ride.miles)} miles from ${escapeHtml(home!)}. Your ride there and back is paid (about $${ride.cost}).` : "";
}

// ───────── The manager's message ─────────

const HEAD: Record<Why, (who: string) => string> = { declined: (w) => `⚠️ <b>${w} can't work</b>`, cancelled: (w) => `🚨 <b>${w} cancelled</b>`, sick: (w) => `🤒 <b>${w} is off sick</b>`, "no-show": (w) => `🕒 <b>${w} hasn't clocked in</b>`, "day off": (w) => `🌴 <b>${w} has the day off</b>`, swap: (w) => `🔁 <b>Swap ${w}</b>` };
const said = (p: Person) => (p.record?.asked ? `said yes ${p.record.yes} of ${p.record.asked} times` : "");
const about = (s: Shift) => `${escapeHtml(s.outlet)} · ${shiftText(s)} · ${ROLES[s.role]}`;

/** Auto-chase is on for this problem's week (Schedule agent 2), and it's cover, not the manager's own swap. */
const chasing = (store: Store, p: Problem) => (store.autoChase?.week === p.week || !!p.chase) && p.why !== "swap";
/** How long auto-chase waits for a reply before calling: the agent's setting, or a minute for a simulation. */
const chaseWait = (store: Store) => store.autoChase?.callAfter ?? 60_000;
const mins = (ms: number) => `${Math.max(1, Math.round(ms / 60_000))} min`;

/** What covering costs with this person: their pay for the shift, plus the ride from another outlet. */
const payFor = (k: Knowledge, s: Shift) => Math.round(hoursOf(s) * k.pay[s.role]);
const costText = (k: Knowledge, s: Shift, c: Option) => `$${payFor(k, s)}${c.ride ? ` + $${c.ride} ride` : ""}`;
const rideText = (c: Option, s: Shift) => (c.ride ? ` (${escapeHtml(c.person.outlet)}, $${c.ride} ride there and back)` : c.person.outlet === s.outlet ? "" : ` (${escapeHtml(c.person.outlet)})`);

/**
 * The manager's notes on their team (My restaurant), applied to who can cover: a new order, people the notes say not to
 * ask, and the note behind each change, as lines for the manager. Worked out once for each shift.
 */
async function byNotes(store: Store, p: Problem, can: Option[], ctx: Ctx): Promise<{ can: Option[]; lines: string[]; why: (name: string) => string | undefined }> {
  const none = { can, lines: [], why: () => undefined };
  if (!ctx.judge || p.why === "swap" || !can.length) return none;
  if (!p.judged) {
    const shifts = (name: string) => theirs(store, name).filter((s) => mondayOf(s.date) === p.week).length;
    const people = can.slice(0, 12).map((c) => ({ name: c.person.name, outlet: c.person.outlet, hours: c.hours, shifts: shifts(c.person.name), ride: c.ride, record: said(c.person) }));
    p.judged = (await ctx.judge(`${p.shift.outlet}, ${shiftText(p.shift)}, ${ROLES[p.shift.role]}`, people).catch((e) => void console.warn("[moncafe] team notes not applied:", e instanceof Error ? e.message : e))) ?? { order: [], why: {}, skip: {} };
  }
  const j = p.judged;
  const at = (name: string) => (j.order.includes(name) ? j.order.indexOf(name) : j.order.length);
  // Stable: people no note is about keep the rules' order. Someone who offered stays first.
  const kept = can.filter((c) => !(c.person.name in j.skip)).sort((a, b) => Number(b.volunteer) - Number(a.volunteer) || at(a.person.name) - at(b.person.name));
  const lines = [
    ...kept.slice(0, 3).filter((c) => j.why[c.person.name]).map((c) => `📝 ${escapeHtml(first(c.person.name))}: ${escapeHtml(j.why[c.person.name])}`),
    ...can.filter((c) => c.person.name in j.skip).slice(0, 3).map((c) => `📝 Not asking ${escapeHtml(first(c.person.name))}: ${escapeHtml(j.skip[c.person.name])}`),
  ];
  return { can: kept, lines, why: (name) => j.why[name] };
}

async function tellManager(store: Store, p: Problem, ctx: Ctx, note = "") {
  const notes = await byNotes(store, p, candidates(store, p, ctx.knowledge), ctx);
  const can = notes.can;
  // Auto-chase: the next person who can take it within the rules (no overtime) is asked straight away; the manager is told.
  if (chasing(store, p)) {
    const next = can.find((c) => onTelegram(store, ctx, c.person.name));
    // The notes that decided the order, once, at the top of the chase.
    if (next && notes.lines.length && !p.log?.some((l) => l.startsWith("📝"))) (p.log ??= []).push(...notes.lines);
    if (next) return autoAsk(store, p, next, ctx, notes.why(next.person.name));
    // Nobody left to ask on Telegram: the chase's message says so, and the manager gets the usual list below.
    if (p.log?.length) await chaseCard(p, ctx, "🙋 Nobody else on Telegram can take it within the rules. Over to you, below.", false);
  }
  // A swap is the manager's own change, so it can go to anyone. Cover is asked for on Telegram, or by phone.
  const buttonsFor = p.why === "swap" ? can.slice(0, 5) : can.filter((c) => onTelegram(store, ctx, c.person.name)).slice(0, 3);
  const byPhone = p.why === "swap" ? [] : can.filter((c) => !onTelegram(store, ctx, c.person.name)).slice(0, 4);
  const where = (x: Person) => (x.outlet === p.shift.outlet ? "" : `, ${x.outlet}`);
  const hours = (c: (typeof can)[number]) => `${Math.round(c.hours)} h that week`;
  const phone = (x: Person) => (x.phone ? ` · ${x.phone}` : "");
  // Only the outlet's own people: the ones the manager would have thought of.
  const skipped = eligible(store, p, ctx.knowledge).filter((c) => c.person.secondJob && c.person.outlet === p.shift.outlet).map((c) => c.person.name);
  const theirPhone = p.why === "no-show" && !p.note ? phoneOf(store, p.week, p.who) : undefined;
  p.options = buttonsFor.map((c) => c.person.name);
  p.state = "open";
  p.asked = undefined;
  p.text = `${HEAD[p.why](escapeHtml(p.who))}\n${about(p.shift)}${p.note ? `\n${p.note}` : ""}${["declined", "swap", "day off"].includes(p.why) ? "" : `\n${inText(startsIn(p.shift, ctx.now))}`}${theirPhone ? `\n📞 Call ${escapeHtml(first(p.who))} first: ${escapeHtml(theirPhone)}` : ""}`;
  const body = !can.length
    ? `\n\nNobody can cover this within the rules.${skipped.length ? ` ${escapeHtml(list(skipped.slice(0, 3)))} could, but ${skipped.length > 1 ? "they have second jobs" : "has a second job"}.` : ""}`
    : (buttonsFor.length ? `\n\n${p.why === "swap" ? "Who should have this shift?" : "Who should I ask?"}` : "") +
      (byPhone.length ? `\n\n${buttonsFor.length ? "Or call" : "These people can cover. They aren't on Telegram, so call them"}:\n${byPhone.map((c) => `• ${escapeHtml(`${c.person.name}${where(c.person)} (${[said(c.person), hours(c), c.ride && `$${c.ride} ride`].filter(Boolean).join(", ")})${phone(c.person)}`)}`).join("\n")}` : "") +
      (notes.lines.length ? `\n\n${notes.lines.join("\n")}` : "") +
      // Nobody at this store can: what each option costs, their pay plus the ride there and back.
      (can.every((c) => c.ride) && p.why !== "swap" ? `\n\n💵 ${[...buttonsFor, ...byPhone].slice(0, 4).map((c) => `${escapeHtml(first(c.person.name))} ${costText(ctx.knowledge, p.shift, c)}`).join(" · ")}` : "") +
      (skipped.length ? `\n\nNot asked, second job: ${escapeHtml(list(skipped.slice(0, 3)))}.` : "");
  const buttons = [
    ...buttonsFor.map((c, i) => [{ text: `${p.why === "swap" ? "" : "Ask "}${c.person.name}${where(c.person)} · ${c.ride ? `+$${c.ride} ride` : said(c.person) || hours(c)}`, data: `cover:${p.id}:${i}` }]),
    [{ text: p.why === "swap" ? `Keep ${first(p.who)}` : "I'll sort it myself", data: `cover:${p.id}:me` }],
  ];
  p.messageId = await ctx.io.manager(p.chat, note + p.text + body, buttons);
}

/**
 * Auto-chase keeps one message per shift and updates it as the chase goes (asked, no reply, called, said no, covered),
 * instead of a new message for each step. `now`: what's happening; `going`: it's still on, so the manager can step in.
 */
async function chaseCard(p: Problem, ctx: Ctx, now: string, going = true) {
  p.text = `${HEAD[p.why](escapeHtml(p.who))}\n${about(p.shift)}${p.note ? `\n${p.note}` : ""}\n${inText(startsIn(p.shift, ctx.now))}\n\n🤖 <b>Chasing cover for you</b>${p.log?.length ? `\n${p.log.join("\n")}` : ""}`;
  const html = `${p.text}\n${now}`;
  const buttons = going ? [[{ text: "I'll sort it myself", data: `cover:${p.id}:me` }]] : [];
  if (p.messageId) await ctx.io.editManager(p.chat, p.messageId, html, buttons);
  else p.messageId = await ctx.io.manager(p.chat, html, buttons);
}

async function autoAsk(store: Store, p: Problem, next: Option, ctx: Ctx, why?: string) {
  const x = next.person;
  const cap = Math.min(x.maxHours, ctx.knowledge.limits.maxHours);
  const after = Math.round((next.hours + hoursOf(p.shift)) * 10) / 10;
  p.options = [x.name];
  p.state = "open";
  p.asked = undefined;
  p.called = false;
  p.log ??= [];
  await chaseCard(p, ctx, `⏳ Asking ${escapeHtml(x.name)}${rideText(next, p.shift)}: ${after} of ${cap} h with this shift, so no overtime.${why ? ` 📝 ${escapeHtml(why)}.` : ""} No reply in ${mins(chaseWait(store))}: I'll call.`);
  await chooseCover(store, p.id, "0", ctx);
}

/** Auto-chase was just turned on: shifts already waiting for cover this week get chased now. Their people's names. */
export async function chaseOpen(store: Store, week: string, ctx: Ctx): Promise<string[]> {
  const open = store.problems.filter((p) => p.week === week && p.state === "open" && p.why !== "swap");
  for (const p of open) await tellManager(store, p, ctx);
  return open.map((p) => p.who);
}

/** Auto-chase, no reply: phone them once; still nothing after another wait, ask the next person. */
async function autoLate(store: Store, p: Problem, ctx: Ctx) {
  const name = p.asked!;
  const wait = chaseWait(store);
  if (p.called) {
    p.tried.push(name);
    (p.log ??= []).push(`❌ ${escapeHtml(first(name))} didn't answer the message or the call.`);
    return tellManager(store, p, ctx, `${escapeHtml(first(name))} didn't answer.\n\n`);
  }
  p.called = true;
  const say = `Hi ${first(name)}, this is KoreFi calling for ${restaurantName()}. Can you cover a shift: ${dayText(p.shift.date)}, ${timeText(p.shift.start)} to ${timeText(p.shift.end)}, at ${p.shift.outlet}? Please reply yes or no in Telegram or WhatsApp.`;
  let how: string;
  try {
    how = ctx.io.call ? await ctx.io.call(name, phoneOf(store, p.week, name), say) : "there's no phone line set up";
  } catch (e) {
    how = `the call didn't go through: ${e instanceof Error ? e.message : String(e)}`;
  }
  await chaseCard(p, ctx, `📞 No reply from ${escapeHtml(first(name))}, so I called (${escapeHtml(how)}). Still nothing in ${mins(wait)}: I'll ask the next person.`);
  store.queue.push({ at: ctx.now.getTime() + wait, do: "late", person: name, week: p.week, problem: p.id });
}

const newProblem = (store: Store, week: string, shift: Shift, why: Why, chat: string): Problem => {
  const p: Problem = { id: String(store.nextId++), chat, week, shift: { ...shift }, who: shift.person!, why, tried: [], state: "open", options: [] };
  store.problems.push(p);
  return p;
};

/** `chat`: the outlet's manager, unless a manager asked for this in their own chat. */
async function cantWork(store: Store, week: string, shift: Shift, why: Why, ctx: Ctx, chat = (handsOn(store, week) && store.handsOn!.chat) || ctx.chatFor(shift.outlet), note?: string, chase?: boolean) {
  const who = shift.person!;
  shift.status = "out";
  if (!store.out.some((o) => o.person === who && o.date === shift.date)) store.out.push({ person: who, date: shift.date });
  const p = newProblem(store, week, shift, why, chat);
  p.note = note;
  p.chase = chase;
  await tellManager(store, p, ctx);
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
/** When to send the heads-up before a shift: the hours set in My restaurant, or 8 PM the evening before if that's before 6 AM. Null: off. */
function soonAt(s: Shift, k: Knowledge): number | null {
  if (!k.limits.remindBefore) return null;
  const at = new Date(startOf(s) - k.limits.remindBefore * 3_600_000);
  if (at.getHours() >= 6 && localDay(at) === s.date) return at.getTime();
  const [y, m, d] = s.date.split("-").map(Number);
  return new Date(y, m - 1, d - 1, 20).getTime();
}
/** The heads-up before a shift and the meal break during it. */
function queueReminders(store: Store, s: Shift, person: string, week: string, ctx: Ctx) {
  for (const [kind, at] of [["soon", soonAt(s, ctx.knowledge)], ["break", breakAt(s, ctx.knowledge)]] as const)
    if (at && at > ctx.now.getTime() && !store.queue.some((j) => j.do === kind && j.person === person && j.date === s.date)) store.queue.push({ at, do: kind, person, week, date: s.date });
}

/** Sends everyone on Telegram their shifts for the week. Returns what to tell the manager. */
export async function inviteStaff(store: Store, week: string, ctx: Ctx): Promise<string> {
  const w = store.weeks[week];
  if (!w) return "That schedule was replaced. Use the newest message.";
  const hands = handsOn(store, week);
  // Hands-on demo: exactly its staff, whichever manager tapped (they may run other outlets).
  const names = [...new Set([...ctx.bots.keys(), ...Object.keys(store.members)])].filter((n) => (hands ? store.handsOn!.only.includes(n) && w.people.some((p) => p.name === n && (!ctx.outlets || ctx.outlets.includes(p.outlet))) : w.people.some((p) => p.name === n && mine(ctx, p.outlet))));
  if (!names.length) return ctx.bots.size ? "None of your staff are on Telegram." : "No staff are on Telegram yet. Add them in KoreFi: Integrations, Telegram.";
  const { breakAfter, breakMinutes } = ctx.knowledge.limits;
  const invited: string[] = [];
  const noChat: string[] = [];
  for (const name of names) {
    const theirs = w.shifts.filter((s) => s.person === name && !s.status && startsIn(s, ctx.now) > 0).sort((a, b) => a.date.localeCompare(b.date));
    if (!theirs.length) continue;
    const lines = theirs.map((s) => `• ${shiftText(s)}${breakMinutes && hoursOf(s) >= breakAfter ? ` (${breakMinutes}-minute meal break)` : ""}`);
    // Hands-on demo: in their bot's private chat, where the presenter taps for them. No reminder: the flow calls instead.
    if (hands && ctx.bots.has(name) && ctx.io.dm) {
      const id = await ctx.io.dm(name, `👋 Hi ${escapeHtml(first(name))}, your shifts at ${escapeHtml(theirs[0].outlet)}, ${w.weekLabel}:\n${lines.join("\n")}\n\nCan you work these?`, [[{ text: "Yes", data: `rsvp:${week}:y` }, { text: "No", data: `rsvp:${week}:n` }]]);
      if (id === null) {
        noChat.push(name);
        continue;
      }
      theirs.forEach((s) => (s.status = "waiting"));
      invited.push(name);
      continue;
    }
    await ctx.io.group(`👋 ${tag(store, name)}, your shifts at ${escapeHtml(theirs[0].outlet)}, ${w.weekLabel}:\n${lines.join("\n")}\n\nCan you work these?`, yesNo(store, name, `rsvp:${week}`));
    theirs.forEach((s) => {
      s.status = "waiting";
      queueReminders(store, s, name, week, ctx);
    });
    invited.push(name);
    const script = ctx.bots.get(name);
    if (script && script !== "omar") store.queue.push({ at: ctx.now.getTime() + SOON * invited.length, do: "reply", person: name, week });
    store.queue.push({ at: ctx.now.getTime() + REMIND, do: "remind", person: name, week });
  }
  queueOpenings(store, week, ctx);
  const start = noChat.length ? ` ${list(noChat.map(first))} couldn't be sent theirs: open ${noChat.length > 1 ? "their bots" : "their bot"} in Telegram, press Start, then tap Invite staff again.` : "";
  if (invited.length) return `Invited ${list(invited.map(first))}.${start}`;
  if (start) return start.trim();
  return w.shifts.some((s) => s.status && s.person && names.includes(s.person)) ? "They've already been invited." : "The staff on Telegram have no shifts left in this schedule.";
}

/** Someone's answer to their week. False: there was nothing left to answer. */
async function answerInvite(store: Store, week: string, name: string, yes: boolean, ctx: Ctx): Promise<boolean> {
  const waiting = store.weeks[week]?.shifts.filter((s) => s.person === name && s.status === "waiting") ?? [];
  if (yes) waiting.forEach((s) => (s.status = "confirmed"));
  else {
    for (const s of waiting) await cantWork(store, week, s, "declined", ctx);
    if (waiting.length) await askOther(store, name, week, ctx);
  }
  return waiting.length > 0;
}

// ───────── Reading what staff write back ─────────

/** Tells a staff member something: in their own bot's chat (the demo), or in the staff group where a real person is tagged. False: no way to reach them. */
async function tellStaff(store: Store, name: string, week: string, html: string, ctx: Ctx, buttons?: Button[][]): Promise<boolean> {
  if (handsOn(store, week) && ctx.bots.has(name) && ctx.io.dm) return (await ctx.io.dm(name, html, buttons)) !== null;
  if (!(name in store.members)) return false;
  await ctx.io.group(`${tag(store, name)}, ${html}`, buttons);
  return true;
}

/** After "no": asks if they could work something else instead. Their next message is read for that (see staffReply). */
async function askOther(store: Store, name: string, week: string, ctx: Ctx) {
  const sent = await tellStaff(store, name, week, "Sorry you can't make it, I've told your manager. Is there another day or shift you could do instead? Just reply here, like “Thursday morning” or “any shift”, or “no”.", ctx);
  if (sent) (store.followUp ??= {})[name] = ctx.now.getTime();
}

/** "Which can't you do?": one button for each shift in the invite, so a No to a whole week doesn't cancel all of it. */
async function askWhich(store: Store, name: string, week: string, ctx: Ctx) {
  const shifts = waitingOf(store, week, name);
  const id = store.members[name] ?? 0;
  const buttons = [...shifts.map((s) => [{ text: `Can't make ${dayText(s.date).split(",").slice(0, 2).join(",")}`, data: `skip:${week}:${id}:${s.date}` }]), [{ text: "None, I can work them all", data: `skip:${week}:${id}:none` }], [{ text: "None of them", data: `skip:${week}:${id}:all` }]];
  (store.followUp ??= {})[name] = ctx.now.getTime();
  await tellStaff(store, name, week, "Which of these can't you work? Tap one, or reply in your own words, like “only Tuesday”.", ctx, buttons);
}
const waitingOf = (store: Store, week: string, name: string) => store.weeks[week]?.shifts.filter((s) => s.person === name && s.status === "waiting") ?? [];

/** Tapped under "which can't you do?": `date` is that shift, "all", or "none". */
export async function skipShifts(store: Store, week: string, name: string, date: string, ctx: Ctx): Promise<{ notice: string; line?: string }> {
  const waiting = waitingOf(store, week, name);
  if (!waiting.length) return { notice: "You've already answered, or the schedule changed." };
  const cant = date === "all" ? waiting : date === "none" ? [] : waiting.filter((s) => s.date === date);
  for (const s of waiting) if (!cant.includes(s)) s.status = "confirmed";
  for (const s of cant) await cantWork(store, week, s, "declined", ctx);
  if (cant.length) await askOther(store, name, week, ctx);
  else delete store.followUp?.[name];
  const line = cant.length ? `❌ You can't make ${list(cant.map((s) => dayText(s.date).split(",").slice(0, 2).join(",")))}. Your manager has been told.` : "✅ You said yes to all of them.";
  return { notice: cant.length ? "OK, your manager has been told." : "Thanks!", line };
}

/** Telegram group or WhatsApp: the tap under "which can't you do?". Only the person it's for counts. */
export async function staffSkip(store: Store, week: string, invited: number, date: string, user: number, ctx: Ctx) {
  const name = memberName(store, invited);
  if (user !== invited || !name) return { notice: `This is for ${name ? first(name) : "someone else"}.` };
  return skipShifts(store, week, name, date, ctx);
}

const hhmm = (m: number) => timeText(m);
const freeText = (f: Free) => `${f.dates.length ? list(f.dates.map((d) => dayText(d).split(",").slice(0, 2).join(","))) : "for other shifts"}${f.from !== undefined || f.to !== undefined ? ` ${f.from !== undefined && f.to !== undefined ? `${hhmm(f.from)}–${hhmm(f.to)}` : f.from !== undefined ? `from ${hhmm(f.from)}` : `until ${hhmm(f.to!)}`}` : ""}`;

/** Someone has a question open with them: an invite, a cover ask, or "which shift?" / "any other shift?". */
export const pendingReply = (store: Store, name: string, now: Date) =>
  !!activeLate(store, name) ||
  Object.values(store.weeks).some((w) => w.shifts.some((s) => s.person === name && s.status === "waiting")) ||
  store.problems.some((p) => p.asked === name && (p.state === "asked" || p.state === "call")) ||
  now.getTime() - (store.followUp?.[name] ?? 0) < 24 * 3_600_000;

/**
 * What a staff member wrote about their shifts, in their own words: "can't do Tuesday, the rest is fine", "no, but I'm
 * free Thursday", "sorry, I'm at a wedding". The shift they mean is worked out, the others stay theirs, and if they're
 * free another time, an open shift that fits is offered to them. False: it wasn't about their shifts.
 */
export async function staffReply(store: Store, name: string, text: string, ctx: Ctx): Promise<boolean> {
  if (!pendingReply(store, name, ctx.now)) return false;
  if (await lateReply(store, name, text, ctx)) return true;
  const mine = Object.values(store.weeks).flatMap((w) => w.shifts).filter((s) => s.person === name && startsIn(s, ctx.now) > 0).sort((a, b) => a.date.localeCompare(b.date));
  const asked = store.problems.find((p) => p.asked === name && (p.state === "asked" || p.state === "call"));
  const r = await readReply(text, { today: localDay(ctx.now), shifts: mine.map((s) => ({ date: s.date, text: shiftText(s), status: s.status ?? "not sent yet" })), cover: asked && `${asked.shift.outlet}, ${shiftText(asked.shift)}` });
  if (r.intent === "other" && !r.free) return false;
  const firstWaiting = mine.find((s) => s.status === "waiting");
  const week = asked?.week ?? (firstWaiting ? mondayOf(firstWaiting.date) : store.latest ?? "");
  const reason = r.reason ? `💬 “${escapeHtml(r.reason)}”` : undefined;
  const say: string[] = [];
  const waiting = mine.filter((s) => s.status === "waiting");
  let outShift: Shift | undefined;
  if (waiting.length) {
    const cant = r.intent === "yes" ? [] : r.cant.length ? waiting.filter((s) => r.cant.includes(s.date)) : r.intent === "no" ? waiting : [];
    if (r.intent === "partial" && !cant.length) {
      await askWhich(store, name, week, ctx);
      return true;
    }
    for (const s of waiting) if (!cant.includes(s)) s.status = "confirmed";
    for (const s of cant) await cantWork(store, mondayOf(s.date), s, "declined", ctx, undefined, reason);
    outShift = cant[0];
    say.push(cant.length ? `Got it, you can't make ${list(cant.map((s) => dayText(s.date).split(",").slice(0, 2).join(",")))}.${waiting.length > cant.length ? ` I've kept the other ${waiting.length - cant.length === 1 ? "shift" : "shifts"} for you.` : ""} I've told your manager.` : "Great, thanks! Your shifts are confirmed.");
  } else if (asked && r.intent !== "other") {
    if (r.intent === "yes") {
      await answerCover(store, asked, true, ctx);
      say.push("Thanks! The shift is yours.");
    } else {
      await answerCover(store, asked, false, ctx, `said no${r.reason ? ` (${escapeHtml(r.reason)})` : ""}`);
      say.push("OK, thanks for replying.");
    }
  }
  if (r.free) say.push(await noteFree(store, name, week, r.free, ctx, outShift ?? asked?.shift));
  else if (r.intent !== "yes" && !say.length) say.push("OK, thanks for letting me know.");
  if (r.free || !asked) delete store.followUp?.[name];
  await tellStaff(store, name, week, say.join(" "), ctx);
  return true;
}

/** They're free another time: kept, so cover asks them first, and an open shift that fits is offered now. What to tell them. */
async function noteFree(store: Store, name: string, week: string, f: Free, ctx: Ctx, about?: Shift): Promise<string> {
  const where = personOf(store, week, name)?.outlet ?? about?.outlet ?? "";
  const dates = f.dates.filter((d) => startsIn({ date: d, start: 0, end: 1440 } as Shift, ctx.now) + 1440 > 0);
  const kept = { ...f, dates, person: name, week: dates[0] ? mondayOf(dates[0]) : week };
  store.free = [...(store.free ?? []).filter((x) => x.person !== name || x.week !== kept.week), kept];
  const open = store.problems.filter((p) => p.state === "open" && p.why !== "swap" && p.who !== name && !p.tried.includes(name) && startsIn(p.shift, ctx.now) > 0 && freeFits(kept, p.shift)).sort((a, b) => a.shift.date.localeCompare(b.shift.date));
  const found = open.map((p) => ({ p, c: eligible(store, p, ctx.knowledge).find((x) => x.person.name === name) })).find((x) => x.c);
  const chat = (found?.p.chat ?? (handsOn(store, week) && store.handsOn!.chat)) || ctx.chatFor(where);
  await ctx.io.manager(chat, `🙋 <b>${escapeHtml(first(name))}</b> can work other shifts: ${escapeHtml(freeText(f))}.${found ? `\nAsking ${escapeHtml(first(name))} about ${escapeHtml(shiftText(found.p.shift))}.` : "\nNo open shift fits yet. They'll be asked first when one does."}`);
  if (found) {
    if (chasing(store, found.p)) await autoAsk(store, found.p, found.c!, ctx);
    else {
      found.p.options = [name];
      await chooseCover(store, found.p.id, "0", ctx);
    }
  }
  return `Thanks, I've noted you're free ${freeText(f)}.${found ? " I've just sent you an open shift that fits. Can you take it?" : " Nothing open fits right now, but I'll ask you first when something does."}`;
}

/** Someone's answer to covering a shift. */
async function answerCover(store: Store, p: Problem, yes: boolean, ctx: Ctx, no = "said no") {
  const name = p.asked!;
  const shift = store.weeks[p.week]?.shifts.find((s) => sameShift(s, p.shift) && s.person === p.who && (s.status === "out" || p.why === "swap"));
  if (!yes || !shift) {
    p.tried.push(name);
    if (chasing(store, p)) (p.log ??= []).push(`❌ ${escapeHtml(first(name))} ${no}.`);
    if (!yes && shift) await askOther(store, name, p.week, ctx);
    return tellManager(store, p, ctx, `${escapeHtml(first(name))} ${no}.\n\n`);
  }
  const called = p.state === "call";
  await give(store, p, shift, name, ctx);
  if (chasing(store, p)) return chaseCard(p, ctx, `✅ <b>${escapeHtml(first(name))} said yes${p.called ? " after the call" : ""}. Covered.</b>${shift.ride ? ` Ride there and back: about $${shift.ride}.` : ""}`, false);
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

/** Moves a shift to someone else. Once staff were invited, the new person has it confirmed, with its reminders. */
function moveShift(store: Store, shift: Shift, name: string, from: string, week: string, ctx: Ctx) {
  const invited = !!shift.status;
  Object.assign(shift, { person: name }, invited ? { status: "confirmed", coverFor: from } : {});
  if (invited && onTelegram(store, ctx, name)) queueReminders(store, shift, name, week, ctx);
  return invited;
}

/** Gives a problem's shift to someone else. */
async function give(store: Store, p: Problem, shift: Shift, name: string, ctx: Ctx) {
  const home = personOf(store, p.week, name)?.outlet;
  const invited = moveShift(store, shift, name, p.who, p.week, ctx);
  p.state = "covered";
  // Borrowed from another store: the ride there and back is part of what this shift costs, and their own manager hears.
  const ride = home && home !== shift.outlet ? rideBetween(home, shift.outlet) : null;
  if (ride?.cost) {
    shift.ride = ride.cost;
    const lender = ctx.chatFor(home!);
    if (lender !== p.chat) await ctx.io.manager(lender, `🚗 <b>${escapeHtml(name)}</b> from ${escapeHtml(home!)} is covering a shift at ${escapeHtml(shift.outlet)}:\n${about(shift)}\nTheir ride there and back is about $${ride.cost}.`);
  }
  if (p.why === "swap" && invited && onTelegram(store, ctx, p.who)) await ctx.io.group(`${tag(store, p.who)}, you no longer have this shift:\n• ${shiftText(shift)}`);
}

/** Something that's due: a scripted reply, a reminder, or someone who hasn't clocked in. */
/** The follow-up a job belongs to, when the owner can switch it off (FOLLOW_UPS). */
const JOB_FOLLOW_UP: Partial<Record<Job["do"], FollowUpKey>> = { soon: "heads_up", break: "meal_break", open: "opening_checklist", "open-check": "opening_checklist", "open-reply": "opening_checklist", upkeep: "upkeep", clock: "late_ladder", "late-ask": "late_ladder" };

export async function runJob(store: Store, j: Job, ctx: Ctx) {
  // Switched off on the canvas: a reminder still leads to the manager's "hasn't replied"; the rest are dropped.
  if (j.do === "remind" && !followUpOn(ctx.knowledge, "invite_reminders")) return void store.queue.push({ at: ctx.now.getTime() + REMIND, do: "late", person: j.person, week: j.week });
  const off = JOB_FOLLOW_UP[j.do];
  if (off && !followUpOn(ctx.knowledge, off)) return;
  // Hands-on demo: the presenter answers for the bots, so nothing scripted happens.
  const script = handsOn(store, j.week) ? undefined : ctx.bots.get(j.person);
  if (j.do === "ask-off") {
    if (!script) return;
    // The first day from next Thursday that hasn't been asked about.
    const thursday = Date.parse(`${mondayOf(localDay(ctx.now))}T00:00:00Z`) + 10 * DAY;
    const date = [0, 1, 2, 3].map((d) => isoDay(thursday + d * DAY)).find((d) => !store.dayOffs.some((o) => o.person === j.person && o.date === d));
    if (!date) return ctx.io.staff(j.person, "I'm good, thanks!");
    await ctx.io.staff(j.person, `Could I have ${dayText(date)} off, please? It's my sister's birthday.`);
    return askDayOff(store, j.person, date, ctx);
  }
  if (j.do === "open" || j.do === "open-check" || j.do === "open-reply" || j.do === "upkeep") return runGuideJob(store, j, ctx);
  const w = store.weeks[j.week];
  if (!w) return;
  const theirs = w.shifts.filter((s) => s.person === j.person);

  if (j.do === "clock" || j.do === "late-ask") {
    const s = theirs.find((x) => startOf(x) + (j.do === "clock" ? 10 * 60_000 : LATE_ASK) === j.at && x.status !== "out" && !x.coverFor);
    // A real person isn't given a made-up no-show, and an old one (the server was off) isn't news.
    if (s && !(j.person in store.members) && ctx.now.getTime() - j.at < 2 * 3_600_000) await startLate(store, j.week, s, ctx);
    return;
  }
  if (j.do === "late-call" || j.do === "late-out" || j.do === "late-in") return lateStep(store, j, ctx);

  if (j.do === "late" && j.problem) {
    const p = store.problems.find((x) => x.id === j.problem);
    if (p?.state === "asked" && p.asked === j.person) await (chasing(store, p) ? autoLate(store, p, ctx) : escalate(store, p, ctx));
    return;
  }

  if (j.do === "soon") {
    const s = theirs.find((x) => x.date === j.date && x.status && x.status !== "out");
    // Not if the shift moved, or it has already started.
    if (!s || startsIn(s, ctx.now) <= 0) return;
    const day = s.date === localDay(ctx.now) ? "today" : "tomorrow";
    await ctx.io.group(`⏰ ${tag(store, j.person)}, you're working ${day}:\n${about(s)}\n${inText(startsIn(s, ctx.now))}.\n\nCan't make it? Write “I can't make ${day}”.`);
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
  const hands = handsOn(store, p.week) && ctx.bots.has(name) && !!ctx.io.dm;
  const ride = rideNote(store, p, name);
  const sent = hands ? await ctx.io.dm!(name, `🙏 Hi ${escapeHtml(first(name))}, can you cover this shift?\n${about(p.shift)}${ride}`, [[{ text: "Yes, I'll take it", data: `ans:${p.id}:y` }, { text: "No", data: `ans:${p.id}:n` }]]) : 0;
  if (!hands) await ctx.io.group(`🙏 ${tag(store, name)}, can you cover this shift?\n${about(p.shift)}${ride}`, yesNo(store, name, `ans:${p.id}`));
  else if (sent === null) await ctx.io.manager(p.chat, `⚠️ ${escapeHtml(first(name))} couldn't be asked: open ${escapeHtml(first(name))}'s bot in Telegram and press Start.`);
  p.state = "asked";
  p.asked = name;
  // Omar never answers a cover request, so the demo shows the call. Hands-on: whoever the presenter leaves is called.
  if (!hands && ctx.bots.has(name) && ctx.bots.get(name) !== "omar") store.queue.push({ at: ctx.now.getTime() + SOON, do: "cover", person: name, week: p.week, problem: p.id });
  else store.queue.push({ at: ctx.now.getTime() + (chasing(store, p) ? chaseWait(store) : ESCALATE), do: "late", person: name, week: p.week, problem: p.id });
  if (!chasing(store, p)) await close(`⏳ Asked ${escapeHtml(first(name))}.`);
  return `Asked ${first(name)}.`;
}

// ───────── From KoreFi: the dashboard and the chat ─────────

/** One shift in a week, as the browser names it. */
export type ShiftRef = Same & { person: string | null };
const findRef = (store: Store, week: string, r: ShiftRef) => store.weeks[week]?.shifts.find((s) => sameShift(s, r) && s.person === r.person);
export const isOver = (s: Shift, now: Date) => startsIn(s, now) + s.end - s.start <= 0;
/** The cover (or swap) already under way for a shift. */
export const problemFor = (store: Store, week: string, s: Shift) => store.problems.filter((p) => p.week === week && p.who === s.person && sameShift(p.shift, s) && p.state !== "covered" && (p.why === "swap") === (s.status !== "out")).at(-1);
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
  if (!mine(ctx, ref.outlet)) return NOT_YOURS;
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
  if (!mine(ctx, ref.outlet)) return NOT_YOURS;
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
  // Today's latecomer, if their shift has started and the ladder hasn't: it starts now.
  const offset = (j: Job) => (j.do === "clock" ? 10 * 60_000 : LATE_ASK);
  const job = store.queue.find((j) => (j.do === "clock" || j.do === "late-ask") && started.some((s) => s.person === j.person && startOf(s) + offset(j) === j.at && s.status !== "out" && !s.coverFor));
  if (job && !(job.person in store.members)) {
    store.queue = store.queue.filter((j) => j !== job);
    await startLate(store, w.weekStart, started.find((x) => x.person === job.person && startOf(x) + offset(job) === job.at)!, ctx, { chat: ctx.chat, asked: true });
  }
  const late = (store.lates ?? []).filter((l) => l.shift.date === today && l.state !== "out" && mine(ctx, l.shift.outlet));
  const ladderOut = (p: Problem) => (store.lates ?? []).some((l) => l.person === p.who && l.shift.date === p.shift.date && l.state === "out");
  const missing = store.problems.filter((p) => p.shift.date === today && mine(ctx, p.shift.outlet) && (p.why === "no-show" || ladderOut(p)));
  const lines = [
    ...late.map((l) => `${l.state === "here" ? "✅" : l.state === "eta" ? "⏱" : "⏳"} ${escapeHtml(l.person)}, ${escapeHtml(l.shift.outlet)}: ${l.state === "here" ? `in, ${l.eta} min late.` : l.state === "eta" ? `on the way, about ${l.eta} min. No cover needed.` : l.state === "called" ? "no reply to the text, so I called. No-show in 5 min if still nothing." : "not in yet. I've texted them."}`),
    ...missing.map((p) => `🕒 ${escapeHtml(p.who)} didn't clock in at ${escapeHtml(p.shift.outlet)}. ${p.state === "covered" ? "The shift is covered." : p.state === "asked" ? `Waiting for ${escapeHtml(first(p.asked!))} to reply.` : p.state === "call" ? `${escapeHtml(first(p.asked!))} hasn't replied. Call them.` : "It isn't covered yet."}`),
  ];
  return say(lines.length ? lines.join("\n") : `✅ Everyone has clocked in: ${started.filter((s) => s.person && s.status !== "out").length} people so far today.`);
}

// ───────── After the invites: one summary for the manager ─────────

const dayShort = (date: string) => dayText(date).split(",").slice(0, 2).join(",");
const shiftShort = (s: Shift) => `${dayShort(s.date)} ${timeText(s.start)}`;

/** What's happening with a shift someone couldn't work, in a few words. */
function coverState(p: Problem, now?: Shift): string {
  if (p.state === "covered") return `${now?.person ? `${escapeHtml(first(now.person))} is covering` : "covered"}${now?.ride ? ` (+$${now.ride} ride)` : ""}`;
  if (p.state === "asked") return `asking ${escapeHtml(first(p.asked!))}`;
  if (p.state === "call") return `${escapeHtml(first(p.asked!))} hasn't replied, call them`;
  if (p.state === "manual") return "you're sorting it";
  return "nobody yet";
}

/**
 * The invite round is over (Schedule agent 2's Wait for Replies): one message to each manager with who said yes, the
 * shifts being covered and why, who's free for more, who hasn't answered, and the shifts nobody has, each with the best
 * person to take it and a button to give it to them. `only`: send it to this chat only. How many messages were sent.
 */
export async function inviteSummary(store: Store, week: string, ctx: Ctx, only?: string): Promise<number> {
  const w = store.weeks[week];
  if (!w) return 0;
  const hands = handsOn(store, week) ? store.handsOn! : undefined;
  // The outlets each chat looks after: the hands-on demo's people's, or each outlet's manager's.
  const handsOutlets = new Set(w.people.filter((p) => hands?.only.includes(p.name)).map((p) => p.outlet));
  const chatOf = (outlet: string) => (hands ? (handsOutlets.has(outlet) ? hands.chat || ctx.chatFor(outlet) : null) : ctx.chatFor(outlet));
  const chats = new Map<string, Set<string>>();
  for (const s of w.shifts.filter((x) => x.status)) {
    const chat = chatOf(s.outlet);
    if (chat && (!only || chat === only)) (chats.get(chat) ?? chats.set(chat, new Set()).get(chat)!).add(s.outlet);
  }
  // Asked for again ("Summary") in a chat that wasn't sent invites: its own outlets.
  if (only && !chats.size) for (const o of ctx.knowledge.outlets.filter((x) => mine(ctx, x.name) && w.shifts.some((s) => s.outlet === x.name && s.status))) (chats.get(only) ?? chats.set(only, new Set()).get(only)!).add(o.name);
  let sent = 0;
  for (const [chat, outlets] of chats) {
    const here = (s: Shift) => outlets.has(s.outlet);
    const shifts = w.shifts.map((s, i) => ({ s, i })).filter(({ s }) => here(s));
    const count = new Map<string, number>();
    for (const { s } of shifts) if (s.status === "confirmed" && s.person && !s.coverFor) count.set(s.person, (count.get(s.person) ?? 0) + 1);
    const yes = [...count].map(([n, c]) => `${escapeHtml(first(n))} (${c})`);
    const cover = store.problems.filter((p) => p.week === week && p.why !== "swap" && here(p.shift));
    const free = (store.free ?? []).filter((f) => f.week === week && w.people.some((p) => p.name === f.person && outlets.has(p.outlet)));
    const waiting = new Map<string, Shift[]>();
    for (const { s } of shifts) if (s.status === "waiting" && s.person) waiting.set(s.person, [...(waiting.get(s.person) ?? []), s]);
    const open = shifts.filter(({ s }) => !s.person && startsIn(s, ctx.now) > 0);
    const best = open.slice(0, 3).map(({ s, i }) => ({ s, i, c: candidates(store, { shift: s, who: "", tried: [], week }, ctx.knowledge)[0] }));
    const lines = [
      `📋 <b>Invites done: ${escapeHtml(w.weekLabel)}</b>${outlets.size === 1 ? ` · ${escapeHtml([...outlets][0])}` : ""}`,
      yes.length ? `\n✅ <b>Said yes:</b> ${list(yes)}` : "",
      cover.length ? `\n🔁 <b>Covering ${cover.length} ${cover.length === 1 ? "shift" : "shifts"}:</b>\n${cover.map((p) => `• ${escapeHtml(first(p.who))}, ${shiftShort(p.shift)}: ${coverState(p, w.shifts.find((s) => sameShift(s, p.shift) && s.coverFor === p.who))}${p.note?.startsWith("💬") ? ` ${p.note}` : ""}`).join("\n")}` : "",
      free.length ? `\n🙋 <b>Free for more:</b> ${free.map((f) => `${escapeHtml(first(f.person))}, ${escapeHtml(freeText(f))}`).join("; ")}` : "",
      waiting.size ? `\n📞 <b>No reply:</b> ${list([...waiting].map(([n, ss]) => `${escapeHtml(first(n))} (${ss.map((s) => dayShort(s.date).split(",")[0]).join(", ")})`))}. I'll phone them.` : "",
      open.length ? `\n⚠️ <b>Nobody has ${open.length === 1 ? "this shift" : `these ${open.length} shifts`}:</b>\n${best.map(({ s, c }) => `• ${shiftShort(s)}, ${ROLES[s.role]}: ${c ? `best is ${escapeHtml(c.person.name)}${rideText(c, s)}, ${costText(ctx.knowledge, s, c)}` : "nobody can take it within the rules"}`).join("\n")}${open.length > best.length ? `\n…and ${open.length - best.length} more.` : ""}` : "",
      !cover.some((p) => p.state !== "covered") && !waiting.size && !open.length ? "\n🎉 Every shift has someone." : "",
    ].filter(Boolean);
    const buttons = best.filter((b) => b.c).map((b) => [{ text: `Give ${dayShort(b.s.date).split(",")[0]} ${ROLES[b.s.role]} to ${first(b.c!.person.name)}`, data: `fill:${week}:${b.i}` }]);
    await ctx.io.manager(chat, lines.join("\n"), buttons.length ? buttons : undefined);
    sent++;
  }
  return sent;
}

/** "Give Fri Kitchen to Andree" under the summary: the shift nobody had goes to the best person for it now. */
export async function fillShift(store: Store, week: string, index: string, ctx: Ctx): Promise<string> {
  const w = store.weeks[week];
  const s = w?.shifts[Number(index)];
  if (!s) return CHANGED;
  if (s.person) return `${first(s.person)} already has it.`;
  if (!mine(ctx, s.outlet)) return "Another manager looks after this outlet.";
  if (isOver(s, ctx.now)) return "This shift is over.";
  const c = candidates(store, { shift: s, who: "", tried: [], week }, ctx.knowledge)[0];
  if (!c) return "Nobody can take it within the rules now.";
  const name = c.person.name;
  s.person = name;
  if (c.ride) s.ride = c.ride;
  // Staff were already sent their shifts: this one is theirs too, with its reminders, and they're told.
  if (w.shifts.some((x) => x.status)) {
    s.status = "confirmed";
    if (onTelegram(store, ctx, name)) queueReminders(store, s, name, week, ctx);
    const told = await tellStaff(store, name, week, `your manager gave you another shift:\n${about(s)}${c.ride ? `\n🚗 Your ride there and back is paid (about $${c.ride}).` : ""}`, ctx);
    await ctx.io.manager(ctx.chat, `✅ <b>${escapeHtml(name)}</b> has ${escapeHtml(shiftShort(s))}, ${ROLES[s.role]} at ${escapeHtml(s.outlet)} (${costText(ctx.knowledge, s, c)}).${told ? "" : ` They aren't on Telegram, so let ${escapeHtml(first(name))} know.`}`);
  }
  return `${first(name)} has the shift.`;
}

// ───────── Late arrivals (Schedule agent 2) ─────────

/** The ladder's marks after the shift starts: text them at +5 min, phone at +15, a no-show at +20. */
const LATE_ASK = 5 * 60_000;
const LATE_CALL = 10 * 60_000;
const LATE_OUT = 5 * 60_000;
/** A simulated late arrival runs 10 shift minutes in each real minute. */
const SIM_SPEED = 10;

const activeLate = (store: Store, name: string) => (store.lates ?? []).find((l) => l.person === name && (l.state === "asked" || l.state === "called"));
/** The shift's own clock (the simulated one, when it's simulated), in minutes from midnight. */
const lateClock = (l: Late, now: Date) => l.shift.start + 5 + Math.round(((now.getTime() - l.at) / 60_000) * l.speed);
const stamp = (l: Late, now: Date) => `<b>${timeText(lateClock(l, now))}</b>`;
/** Real time for `ms` of the ladder's clock (a tenth of it when simulated). */
const realMs = (l: Late, ms: number) => Math.round(ms / l.speed);
const dropLateJobs = (store: Store, l: Late) => (store.queue = store.queue.filter((j) => j.problem !== l.id || !j.do.startsWith("late-")));

/** "2nd time late in 30 days": from their record, this one included. Empty the first time. */
function lateRecord(store: Store, name: string, now: Date): string {
  const since = isoDay(Date.parse(`${localDay(now)}T00:00:00Z`) - 30 * DAY);
  const times = (store.lateness?.[name] ?? []).filter((x) => x.date >= since);
  if (times.length < 2) return "";
  const out = times.filter((x) => x.minutes === null).length;
  const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  return `📒 ${nth(times.length)} time late in 30 days${out ? `, ${out} of them no-shows` : ""}.`;
}
function remember(store: Store, l: Late, minutes: number | null) {
  const record = (store.lateness ??= {});
  record[l.person] = [...(record[l.person] ?? []).filter((x) => x.date !== l.shift.date), { date: l.shift.date, minutes }].slice(-20);
}

/** Texts the latecomer: their bot's private chat (the demo), or the staff group where a real person is tagged. */
async function tellLate(store: Store, l: Late, html: string, ctx: Ctx, buttons?: Button[][]): Promise<boolean> {
  if (ctx.bots.has(l.person) && ctx.io.dm && (l.sim || handsOn(store, l.week))) return (await ctx.io.dm(l.person, html, buttons)) !== null;
  if (!(l.person in store.members)) return false;
  await ctx.io.group(`${tag(store, l.person)}, ${html}`, buttons);
  return true;
}

/** +5 min: the shift started without them. They're texted, and the manager isn't bothered yet. */
/** `asked`: the manager asked who isn't in, so someone who can't be texted is a no-show now, not in 10 minutes. */
export async function startLate(store: Store, week: string, shift: Shift, ctx: Ctx, opts: { chat?: string; sim?: boolean; asked?: boolean } = {}): Promise<Late> {
  const name = shift.person!;
  // A ladder already going for this shift is replaced (a second simulation, say).
  for (const old of (store.lates ?? []).filter((l) => l.person === name && l.shift.date === shift.date && l.state !== "here" && l.state !== "out")) {
    dropLateJobs(store, old);
    old.state = "out";
  }
  const l: Late = { id: String(store.nextId++), week, shift: { ...shift }, person: name, chat: opts.chat ?? ((handsOn(store, week) && store.handsOn!.chat) || ctx.chatFor(shift.outlet)), state: "asked", at: ctx.now.getTime(), speed: opts.sim ? SIM_SPEED : 1, sim: opts.sim, log: [] };
  (store.lates ??= []).push(l);
  const id = store.members[name] ?? 0;
  const texted = await tellLate(store, l, `👋 Hi ${escapeHtml(first(name))}, your shift at ${escapeHtml(shift.outlet)} started at ${timeText(shift.start)} and you haven't clocked in. Are you on your way?`, ctx, [
    [{ text: "On my way, ~10 min", data: `eta:${l.id}:10:${id}` }, { text: "~20 min", data: `eta:${l.id}:20:${id}` }],
    [{ text: "I can't come today", data: `eta:${l.id}:no:${id}` }],
  ]);
  l.log.push(`${stamp(l, ctx.now)} Not clocked in. ${texted ? `Texted ${escapeHtml(first(name))}.` : `Couldn't text ${escapeHtml(first(name))}: not on Telegram or WhatsApp.`}`);
  // Someone who can't be texted can't be phoned from here either (the demo's calls all ring one phone): straight to +15.
  if (!texted && opts.asked) {
    await lateOut(store, l, ctx, `${stamp(l, ctx.now)} Still not in: a no-show. Finding cover.`, "no-show");
    return l;
  }
  store.queue.push({ at: ctx.now.getTime() + realMs(l, LATE_CALL), do: texted ? "late-call" : "late-out", person: name, week, problem: l.id });
  return l;
}

/** The ladder's next mark: +15 phone them, +20 a no-show, or (after an ETA) they arrive. */
async function lateStep(store: Store, j: Job, ctx: Ctx) {
  const l = (store.lates ?? []).find((x) => x.id === j.problem);
  if (!l) return;
  if (j.do === "late-in") {
    if (l.state !== "eta") return;
    l.state = "here";
    const minutes = lateClock(l, ctx.now) - l.shift.start;
    l.eta = minutes;
    remember(store, l, minutes);
    l.log.push(`${stamp(l, ctx.now)} Clocked in, ${minutes} min late.`);
    const record = lateRecord(store, l.person, ctx.now);
    const html = `✅ <b>${escapeHtml(first(l.person))} is in</b>, ${minutes} min late · ${escapeHtml(l.shift.outlet)}${record ? `\n${record}` : ""}`;
    if (l.messageId) await ctx.io.editManager(l.chat, l.messageId, html);
    else await ctx.io.manager(l.chat, html);
    return;
  }
  if (l.state !== "asked" && l.state !== "called") return;
  if (j.do === "late-call" && l.state === "asked") {
    l.state = "called";
    const say = `Hi ${first(l.person)}, this is KoreFi calling for ${restaurantName()}. Your shift at ${l.shift.outlet} started at ${timeText(l.shift.start)} and you haven't clocked in. If you're on your way, reply in Telegram with how long you'll be. If you can't come, say so and we'll find cover.`;
    let how: string;
    try {
      how = ctx.io.call ? await ctx.io.call(l.person, phoneOf(store, l.week, l.person), say) : "there's no phone line set up";
    } catch (e) {
      how = `the call didn't go through: ${e instanceof Error ? e.message : String(e)}`;
    }
    l.log.push(`${stamp(l, ctx.now)} No reply, so I called ${escapeHtml(first(l.person))} (${escapeHtml(how)}).`);
    store.queue.push({ at: ctx.now.getTime() + realMs(l, LATE_OUT), do: "late-out", person: l.person, week: l.week, problem: l.id });
    return;
  }
  if (j.do === "late-out") return lateOut(store, l, ctx, `${stamp(l, ctx.now)} Still nothing: a no-show. Finding cover.`, "no-show");
}

/** They're not coming: the shift is out, and cover is chased now, with the whole timeline on the manager's message. */
async function lateOut(store: Store, l: Late, ctx: Ctx, line: string, why: Why) {
  dropLateJobs(store, l);
  l.state = "out";
  l.log.push(line);
  remember(store, l, null);
  const shift = store.weeks[l.week]?.shifts.find((s) => sameShift(s, l.shift) && s.person === l.person && s.status !== "out");
  if (!shift) return;
  const record = lateRecord(store, l.person, ctx.now);
  await cantWork(store, l.week, shift, why, ctx, l.chat, `⏰ <b>What happened</b>\n${l.log.join("\n")}${record ? `\n${record}` : ""}`, l.sim);
}

/** Their answer to "are you on your way?": minutes ("10", "20") or "no". */
export async function lateAnswer(store: Store, id: string, answer: string, name: string, ctx: Ctx): Promise<{ notice: string; line?: string }> {
  const l = (store.lates ?? []).find((x) => x.id === id);
  if (!l || l.person !== name || (l.state !== "asked" && l.state !== "called")) return { notice: "Your manager already knows." };
  if (answer === "no") {
    await lateOut(store, l, ctx, `${stamp(l, ctx.now)} ${escapeHtml(first(name))} said they can't come. Finding cover.`, "cancelled");
    return { notice: "OK, I've told your manager.", line: "❌ You can't come today. Your manager has been told, and cover is being found." };
  }
  const eta = Math.max(1, Math.min(120, Number(answer) || 10));
  dropLateJobs(store, l);
  l.state = "eta";
  l.eta = eta;
  l.log.push(`${stamp(l, ctx.now)} ${escapeHtml(first(name))}: on the way, about ${eta} min.`);
  const record = lateRecord(store, name, ctx.now);
  // One quiet line for the manager: nothing to do, no cover chased.
  l.messageId = await ctx.io.manager(l.chat, `⏱ <b>${escapeHtml(first(name))} is running late</b> · ${escapeHtml(l.shift.outlet)}, ${timeText(l.shift.start)} shift\nOn the way, in about ${eta} min (${timeText(lateClock(l, ctx.now) + eta)}). No cover needed.${record ? `\n${record}` : ""}`);
  // The made-up clock-in: they arrive when they said.
  store.queue.push({ at: ctx.now.getTime() + realMs(l, eta * 60_000), do: "late-in", person: name, week: l.week, problem: l.id });
  return { notice: "Thanks, see you soon!", line: `🏃 On your way, about ${eta} min. Your manager knows.` };
}

/** One late arrival as the dashboard shows it. `minutes`: how late they were, once in. */
export type LateSeen = { person: string; outlet: string; date: string; start: number; state: Late["state"]; eta?: number; minutes?: number; noShow: boolean; asked?: string };
/** Today's late arrivals in `week`, newest last; a shift that was simulated twice shows once. */
export function latesOn(store: Store, week: string, date: string): LateSeen[] {
  const today = (store.lates ?? []).filter((l) => l.week === week && l.shift.date === date);
  return today
    .filter((l, i) => !today.slice(i + 1).some((x) => x.person === l.person && x.shift.start === l.shift.start))
    .map((l) => {
      const p = store.problems.filter((x) => x.who === l.person && sameShift(x.shift, l.shift)).at(-1);
      return { person: l.person, outlet: l.shift.outlet, date: l.shift.date, start: l.shift.start, state: l.state, eta: l.state === "eta" ? l.eta : undefined, minutes: l.state === "here" ? l.eta : undefined, noShow: p?.why === "no-show", asked: p && (p.state === "asked" || p.state === "call") ? p.asked : undefined };
    });
}

/** The tap in the staff group or on WhatsApp: only the person it's for counts. */
export async function staffLate(store: Store, id: string, answer: string, invited: number, user: number, ctx: Ctx) {
  const name = memberName(store, invited);
  if (user !== invited || !name) return { notice: `This is for ${name ? first(name) : "someone else"}.` };
  return lateAnswer(store, id, answer, name, ctx);
}

/** What a latecomer typed: "5 mins away", "stuck on the bus", "can't make it, sorry". False: not about being late. */
async function lateReply(store: Store, name: string, text: string, ctx: Ctx): Promise<boolean> {
  const l = activeLate(store, name);
  if (!l) return false;
  const t = text.toLowerCase();
  const minutes = /(\d{1,3})\s*(?:m\b|min|mins|minutes)/.exec(t)?.[1] ?? (/half an? hour/.test(t) ? "30" : /\ban? hour\b/.test(t) ? "60" : null);
  const cant = /\b(?:can'?t|cannot|won'?t|not)\s+(?:come|make it|be (?:in|there)|coming|going to make it)|\bsick\b|\bill\b/.test(t);
  const coming = /on my way|omw|running late|coming|be there|nearly|almost|traffic|bus|train|parking|\bsorry\b/.test(t);
  if (!minutes && !cant && !coming) return false;
  const r = await lateAnswer(store, l.id, cant ? "no" : minutes ?? "10", name, ctx);
  await tellLate(store, l, r.line ?? r.notice, ctx);
  return true;
}

/** "Simulate late arrival", "Simulate Leo late": runs the ladder now on a demo bot's next shift, 10 shift minutes a minute. */
export async function simulateLate(store: Store, who: string | null, ctx: Ctx): Promise<void> {
  const say = async (html: string) => void (await ctx.io.manager(ctx.chat, html));
  const named = (n: string) => !who || n.toLowerCase() === who || first(n).toLowerCase() === who;
  // Their next shift that hasn't finished, in a week with a schedule. The demo's bots first, Leo before the others.
  const order = ["leo", "tessa", "nora", "omar"];
  const bots = [...ctx.bots].sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1])).map(([n]) => n);
  const people = who ? [...new Set(Object.values(store.weeks).flatMap((w) => w.people.map((p) => p.name)))].filter(named).sort((a, b) => Number(!ctx.bots.has(a)) - Number(!ctx.bots.has(b))) : bots;
  if (!people.length) return say(who ? `I can't find “${escapeHtml(who)}” in the staff list.` : "There are no demo staff bots set up.");
  const next = (n: string) => Object.values(store.weeks).flatMap((w) => w.shifts.filter((s) => s.person === n && s.status !== "out" && !isOver(s, ctx.now)).map((shift) => ({ week: w.weekStart, shift }))).sort((a, b) => a.shift.date.localeCompare(b.shift.date) || a.shift.start - b.shift.start)[0];
  const pick = people.map((n) => ({ n, f: next(n) })).find((x) => x.f);
  if (!pick) return say(`${escapeHtml(list(people.slice(0, 3).map(first)))} ${people.length === 1 ? "has" : "have"} no shifts coming up. Run the Schedule agent first.`);
  const { week, shift } = pick.f!;
  await say(`🧪 <b>Simulating a late arrival</b>\nIt's ${dayText(shift.date)}, ${timeText(shift.start + 5)}. ${escapeHtml(first(pick.n))} was due at ${escapeHtml(shift.outlet)} at ${timeText(shift.start)} and hasn't clocked in.\n\nEach minute here is 10 on the shift: no reply, and I call in 1 minute; still nothing, it's a no-show a minute later. ${ctx.bots.has(pick.n) ? `Answer in ${escapeHtml(first(pick.n))}'s bot to see the other paths.` : ""}`);
  await startLate(store, week, shift, ctx, { chat: ctx.chat, sim: true });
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
  if (ctx.outlets && !mine(ctx, outletOf(store, o.person) ?? "")) return NOT_YOURS;
  if (o.state !== "open") return "You've already answered this one.";
  o.state = yes ? "yes" : "no";
  if (o.messageId) await ctx.io.editManager(o.chat, o.messageId, `${o.text}\n\n${yes ? "✅ Approved" : "Declined"}`);
  await ctx.io.group(`${tag(store, o.person)}, ${yes ? `your day off on ${dayText(o.date)} is approved 🌴` : `sorry, ${dayText(o.date)} off isn't possible.`}`);
  const shift = yes && shiftOn(store, o.person, o.date);
  if (shift) await cantWork(store, mondayOf(o.date), shift, "day off", ctx, o.chat);
  return yes ? "Approved." : "Declined.";
}

// ───────── Real people, in the staff group ─────────

export const memberName = (store: Store, user: number) => Object.keys(store.members).find((n) => store.members[n] === user);

export async function staffSays(store: Store, user: number, m: StaffSays, ctx: Ctx): Promise<void> {
  if (m.do === "ask") {
    if (!ctx.answer) return;
    const name = memberName(store, user);
    const a = await ctx.answer(m.text).catch((e) => void console.warn("[moncafe] staff question not answered:", e instanceof Error ? e.message : e));
    if (a) await ctx.io.group(`${name ? `${tag(store, name)}, ` : ""}${escapeHtml(a)}`);
    return;
  }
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
  if (m.do === "checklist") {
    const c = (store.checklists ?? []).filter((x) => x.person === name && x.state === "sent").at(-1);
    // "Done" with nothing to tick off is just talk.
    if (!c) return m.missed.length ? ctx.io.group(`${tag(store, name)}, there's no checklist waiting for you.`) : undefined;
    return checklistDone(store, c, m.missed, ctx);
  }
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
  if (kind === "rsvp" && !yes && waitingOf(store, id, name).length > 1) {
    await askWhich(store, name, id, ctx);
    return { notice: "Which one can't you work?", line: `❓ ${escapeHtml(first(name))}: which of these can't you work? See below.` };
  }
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

// ───────── The Staff guide: opening checklist and monthly upkeep ─────────

/** How long the opener has to say the checklist is done before the manager is told. 45 minutes; short for the demo. */
const CHECK_BY = 60_000;
/** One task a line; a leading "1." or "-" is dropped. */
export const tasksIn = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
/** Monthly upkeep lines like "5th: deep clean the walk-in fridge" that fall on `date`. A day past the month's end falls on its last day. */
export function upkeepOn(text: string, date: string): string[] {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return text.split("\n").flatMap((l) => {
    const x = /^\s*(\d{1,2})(?:st|nd|rd|th)?\s*[:\-–—]\s*(.+)$/i.exec(l);
    return x && Math.min(Number(x[1]), last) === d ? [x[2].trim()] : [];
  });
}

/** Who opens: the outlet's morning shift lead, else the first person on the morning shift KoreFi can message. */
function opener(store: Store, ctx: Ctx, outlet: string, date: string): string | undefined {
  const morning = (store.weeks[mondayOf(date)]?.shifts ?? []).filter((s) => s.outlet === outlet && s.date === date && s.part === "morning" && s.person && s.status !== "out" && onTelegram(store, ctx, s.person));
  return (morning.find((s) => s.role === "lead") ?? morning.find((s) => s.role === "barista") ?? morning[0])?.person ?? undefined;
}

/** One "open" job per outlet and day, at its first morning shift. Who gets it is decided then, so cover is counted. */
function queueOpenings(store: Store, week: string, ctx: Ctx) {
  if (!tasksIn(ctx.knowledge.opening).length) return;
  for (const s of store.weeks[week]?.shifts ?? []) {
    if (s.part !== "morning" || !mine(ctx, s.outlet) || startsIn(s, ctx.now) <= 0) continue;
    const j = store.queue.find((x) => x.do === "open" && x.outlet === s.outlet && x.date === s.date);
    if (j) j.at = Math.min(j.at, startOf(s));
    else store.queue.push({ at: startOf(s), do: "open", person: "", week, date: s.date, outlet: s.outlet });
  }
}

/** Sends the opening checklist. Returns who got it, or why nobody did. */
async function sendChecklist(store: Store, outlet: string, date: string, ctx: Ctx): Promise<{ to?: string; why?: string }> {
  const tasks = tasksIn(ctx.knowledge.opening);
  if (!tasks.length) return { why: "The opening checklist is empty. Add it in My restaurant, Staff guide." };
  const before = (store.checklists ??= []).find((c) => c.outlet === outlet && c.date === date);
  if (before) return { why: `${first(before.person)} already has it: ${before.state === "sent" ? "not done yet" : before.missed.length ? `done, except ${list(before.missed.map(String))}` : "all done"}.` };
  const person = opener(store, ctx, outlet, date);
  if (!person) return { why: "nobody on the morning shift gets messages from KoreFi." };
  const c: Checklist = { id: String(store.nextId++), outlet, date, person, state: "sent", missed: [] };
  store.checklists.push(c);
  await ctx.io.group(`☀️ ${tag(store, person)}, you're opening ${escapeHtml(outlet)}. Here's the checklist:\n${tasks.map((t, i) => `${i + 1}. ${escapeHtml(t)}`).join("\n")}\n\nWrite “done” when it's all done, or say what's left, like “done except 3”.`);
  const week = mondayOf(date);
  store.queue.push({ at: ctx.now.getTime() + CHECK_BY, do: "open-check", person, week, problem: c.id });
  // Omar never answers: the manager is told.
  const script = ctx.bots.get(person);
  if (script && script !== "omar") store.queue.push({ at: ctx.now.getTime() + SOON, do: "open-reply", person, week, problem: c.id });
  return { to: person };
}

async function checklistDone(store: Store, c: Checklist, missed: number[], ctx: Ctx) {
  const tasks = tasksIn(ctx.knowledge.opening);
  c.state = "done";
  c.missed = [...new Set(missed)].filter((n) => n >= 1 && n <= tasks.length).sort((a, b) => a - b);
  if (!c.missed.length) return ctx.io.group(`✅ Thanks ${tag(store, c.person)}, ${escapeHtml(c.outlet)} is ready.`);
  await ctx.io.group(`Thanks ${tag(store, c.person)}. I've told your manager what's left.`);
  await ctx.io.manager(ctx.chatFor(c.outlet), `📋 <b>Opening checklist, ${escapeHtml(c.outlet)}</b>\n${escapeHtml(first(c.person))} opened, but these aren't done:\n${c.missed.map((n) => `${n}. ${escapeHtml(tasks[n - 1])}`).join("\n")}`);
}

const STALE = 3 * 3_600_000;
async function runGuideJob(store: Store, j: Job, ctx: Ctx) {
  // The server was off: a checklist or reminder from hours ago isn't news.
  if (ctx.now.getTime() - j.at > STALE) return;
  if (j.do === "open" && j.outlet && j.date) return void (await sendChecklist(store, j.outlet, j.date, ctx));
  if (j.do === "upkeep" && j.date) {
    const due = upkeepOn(ctx.knowledge.upkeep, j.date);
    if (!due.length) return;
    // Each manager once, for their outlets.
    for (const chat of new Set(ctx.knowledge.outlets.map((o) => ctx.chatFor(o.name)))) await ctx.io.manager(chat, `🧰 <b>Monthly upkeep today</b>\n${due.map((t) => `• ${escapeHtml(t)}`).join("\n")}`);
    return;
  }
  const c = (store.checklists ?? []).find((x) => x.id === j.problem);
  if (!c || c.state !== "sent") return;
  if (j.do === "open-reply") {
    const script = ctx.bots.get(c.person);
    const missed = script === "tessa" ? [3] : [];
    await ctx.io.staff(c.person, missed.length ? "Done, except 3. The bakery delivery hasn't come yet." : "All done ✅");
    return checklistDone(store, c, missed, ctx);
  }
  const phone = phoneOf(store, mondayOf(c.date), c.person);
  await ctx.io.manager(ctx.chatFor(c.outlet), `📋 <b>${escapeHtml(first(c.person))} hasn't confirmed the opening checklist</b>\n${escapeHtml(c.outlet)} · ${dayText(c.date)}${phone ? `\n\n📞 ${escapeHtml(phone)}` : ""}`);
}

/** "Send the opening checklist": today's, now, to every outlet opening today. */
export async function openingNow(store: Store, ctx: Ctx): Promise<void> {
  const today = localDay(ctx.now);
  const w = store.weeks[mondayOf(today)];
  const outlets = [...new Set((w?.shifts ?? []).filter((s) => s.date === today && s.part === "morning" && mine(ctx, s.outlet)).map((s) => s.outlet))];
  if (!outlets.length) return void (await ctx.io.manager(ctx.chat, "No outlet has a morning shift today. To make a schedule for this week, set the agent's Build Schedule step to “This week” and run it."));
  const lines: string[] = [];
  let unreachable = 0;
  for (const o of outlets) {
    const r = await sendChecklist(store, o, today, ctx);
    if (r.to) lines.push(`• ${escapeHtml(o)}: sent to ${escapeHtml(first(r.to))}`);
    else if (r.why?.startsWith("The opening")) return void (await ctx.io.manager(ctx.chat, r.why));
    else if (r.why?.startsWith("nobody")) unreachable++;
    else lines.push(`• ${escapeHtml(o)}: ${escapeHtml(r.why ?? "")}`);
  }
  // Outlets whose openers aren't on Telegram or WhatsApp are counted, not listed.
  const rest = unreachable ? `${lines.length ? "\n\n" : ""}${unreachable === 1 ? "1 outlet's opener isn't" : `${unreachable} outlets' openers aren't`} on Telegram or WhatsApp yet.` : "";
  await ctx.io.manager(ctx.chat, `📋 <b>Opening checklist</b>\n${lines.join("\n")}${rest}`);
}

// ───────── Schedule agent 2's hands-on demo: taps in a staff bot's private chat ─────────

/**
 * The presenter tapped a button in `name`'s bot chat: an invite (rsvp), a cover ask (ans), or "Can't make …" on a shift
 * they said yes to (drop), which cancels it, so the manager's chase starts. `line`: added to that message; `buttons`:
 * what it keeps.
 */
export async function botTap(store: Store, name: string, data: string, ctx: Ctx): Promise<{ notice: string; line?: string; buttons?: Button[][] }> {
  const [kind, a, b] = data.split(":");
  if (kind === "rsvp") {
    const w = store.weeks[a];
    if (!w) return { notice: "That schedule was replaced." };
    const yes = b === "y";
    // A no to several shifts: ask which, so the ones they can work aren't cancelled too.
    if (!yes && waitingOf(store, a, name).length > 1) {
      await askWhich(store, name, a, ctx);
      return { notice: "Which one can't you work?", line: "❓ Which of these can't you work? See below." };
    }
    if (!(await answerInvite(store, a, name, yes, ctx))) return { notice: "You've already answered, or the schedule changed." };
    if (!yes) return { notice: "OK, your manager has been told.", line: "❌ You said no. Your manager has been told." };
    const mine = w.shifts.filter((s) => s.person === name && s.status === "confirmed");
    await ctx.io.manager(demoChat(store, a, mine[0]?.outlet ?? "", ctx), `✅ <b>${escapeHtml(first(name))} said yes</b> to ${mine.length === 1 ? "their shift" : `all ${mine.length} shifts`}, ${w.weekLabel}:\n${mine.map((s) => `• ${shiftText(s)}`).join("\n")}`);
    return { notice: "Thanks!", line: "✅ You said yes.", buttons: dropButtons(store, a, name) };
  }
  if (kind === "skip") return skipShifts(store, a, name, data.split(":")[3], ctx);
  if (kind === "eta") return lateAnswer(store, a, b, name, ctx);
  if (kind === "drop") {
    const s = store.weeks[a]?.shifts.find((x) => x.person === name && x.date === b && x.status === "confirmed");
    if (!s) return { notice: "That shift has changed.", buttons: dropButtons(store, a, name) };
    await cantWork(store, a, s, "cancelled", ctx);
    return { notice: "OK, your manager has been told.", line: `❌ You can't make ${dayText(b).split(",").slice(0, 2).join(",")} any more. Your manager has been told.`, buttons: dropButtons(store, a, name) };
  }
  if (kind === "ans") {
    const p = store.problems.find((x) => x.id === a);
    if ((p?.state !== "asked" && p?.state !== "call") || p.asked !== name) return { notice: "This shift is already sorted." };
    const yes = b === "y";
    await answerCover(store, p, yes, ctx);
    return { notice: yes ? "Thanks! The shift is yours." : "OK, thanks for replying.", line: yes ? "✅ Thanks! The shift is yours." : "❌ You said no." };
  }
  return { notice: "That button is from an older message." };
}

/** Where the hands-on demo's manager messages go: the manager it names, or whoever tapped Invite staff. */
const demoChat = (store: Store, week: string, outlet: string, ctx: Ctx) => (handsOn(store, week) && store.handsOn!.chat) || ctx.chatFor(outlet);

/** "Can't make Mon, Dec 14": one button for each shift they said yes to that hasn't started. */
function dropButtons(store: Store, week: string, name: string): Button[][] {
  const now = Date.now();
  return (store.weeks[week]?.shifts ?? [])
    .filter((s) => s.person === name && s.status === "confirmed" && startOf(s) > now)
    .slice(0, 5)
    .map((s) => [{ text: `Can't make ${dayText(s.date).split(",").slice(0, 2).join(",")}`, data: `drop:${week}:${s.date}` }]);
}

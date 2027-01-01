// The staff phone app's practice day (/mobile): the shifts, the chats and what KoreFi answers. Nothing here is saved to
// the restaurant or sent to anyone: the state stays on the phone. No clock and no browser, so
// scripts/moncafe-staff-practice-test.ts can check it. Design: Figma "Staff" 884:30144.
//
// `act`, `moment` and `tick` take a state and give back a new one. KoreFi's replies wait in `later`, so they arrive a
// moment after the question, and other people's a little after that; `tick` delivers what's due.

import { inLanguage } from "./languages";
import { STOCK_NAMES } from "./stockList";
import { gramsText } from "./inventory";
import { countText, settled, type CountCallItem, type CountCallReply } from "./countCall";
import { dayIn, localDay, parseStaff } from "./server/phrases";
import { DAY, isoDay, weekLabel } from "./time";

export const CHATS = { shifts: "Shifts", stock: "Stock count", deliveries: "Deliveries", team: "team" } as const;
export type ChatId = keyof typeof CHATS;
const MANAGER = "Marcus";

/** `state`: asked → on; or finding (someone else) → covered. */
export type Shift = { date: string; from: string; to: string; hours: number; state: "asked" | "on" | "finding" | "covered"; by?: string };
export type Choice = { id: string; label: string };
/** `chat`: the item's picture is picked from its name. */
/** The count as a card, shown before it goes to the manager. `shared`: when it did. */
export type CountCard = { outlet: string; lang: CountCallReply["lang"]; items: CountCallItem[]; notes: string[]; shared?: number };
export type Row = { shift: Shift; detail: string } | { item: string; value: string };
/** `ask` + `choices`: a question, answered once `picked` is set. `tasks`: the opening checklist. */
export type Msg = {
  id: number;
  who: "korefi" | "you" | (string & {});
  at: number;
  text?: string;
  rows?: Row[];
  card?: CountCard;
  tasks?: { text: string; done: boolean }[];
  ask?: string;
  about?: string;
  choices?: Choice[];
  picked?: string;
  photo?: string;
  voice?: number;
  call?: number;
};
type NewMsg = Omit<Msg, "id" | "at">;
type Then = { covered: string; by: string } | "team-take";
type Later = { at: number; /** KoreFi shows as typing until then. */ soon?: boolean; chat: ChatId; msg?: NewMsg; then?: Then };
export type TaskId = "checklist" | "count" | "delivery" | "buy" | "week" | "cover";
/** `note`: how it went, once it's done. */
export type Task = { id: TaskId; done: boolean; note: string };

/** `day`: before the first shift, on shift, finished, or off sick. */
export type StaffState = {
  person: string;
  outlet: string;
  date: string;
  day: "new" | "on" | "over" | "sick";
  chats: Record<ChatId, Msg[]>;
  read: Record<ChatId, number>;
  today: Shift;
  next: Shift;
  week: Shift[];
  /** Days off Marcus agreed to. */
  off: string[];
  tasks: Task[];
  later: Later[];
  /** What a typed answer is about, when there are no choices to tap. */
  expect: "" | "day-off" | "late" | "cant";
  n: number;
};

/** What the app has to fetch: the staff guide's answer, or the next line of the count. */
export type Effect = { do: "guide"; chat: ChatId; text: string } | { do: "count"; text: string } | /** The count is over, or changed after: it goes in the Google Sheet, without asking. */ { do: "sheet" } | { do: "share" } | { do: "see-stock" } | { do: "call-count" };
export type Result = { state: StaffState; effect?: Effect };

// ───────── Days and times ─────────

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const add = (iso: string, days: number) => isoDay(utc(iso).getTime() + days * DAY);
const say = (iso: string, o: Intl.DateTimeFormatOptions) => utc(iso).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
export const weekday = (iso: string) => say(iso, { weekday: "long" });
export const shortDay = (iso: string) => say(iso, { weekday: "short" });
export const dayOfMonth = (iso: string) => String(utc(iso).getUTCDate());
const fullDay = (iso: string) => say(iso, { weekday: "long", month: "long", day: "numeric" });
export const mondayOf = (iso: string) => add(iso, -((utc(iso).getUTCDay() + 6) % 7));
export const weekOf = (iso: string) => weekLabel(utc(mondayOf(iso)).getTime());
/** Stock is counted every day: "Daily count for Dec 22". */
export const dailyCount = (iso: string) => `Daily count for ${say(iso, { month: "short", day: "numeric" })}`;
/** "6:30 AM–2 PM", "2–7 PM" */
export const hoursText = (s: Pick<Shift, "from" | "to">) => (s.from.slice(-2) === s.to.slice(-2) ? `${s.from.slice(0, -3)}–${s.to}` : `${s.from}–${s.to}`);
/** Adds minutes to "6:30 AM". */
function later(time: string, minutes: number): string {
  const [, h, m = "0", half] = /^(\d+)(?::(\d+))? ([AP]M)$/.exec(time)!;
  const all = (Number(h) % 12) * 60 + (half === "PM" ? 720 : 0) + Number(m) + minutes;
  const hour = Math.floor(all / 60) % 24;
  return `${hour % 12 || 12}${all % 60 ? `:${String(all % 60).padStart(2, "0")}` : ""} ${hour < 12 ? "AM" : "PM"}`;
}
/** A day someone wrote: "January 8", "Jan 8", "1/8", or "Friday". */
export function dateIn(text: string, now: Date): string | null {
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const named = new RegExp(`\\b(${months.join("|")})[a-z]*\\.? (\\d{1,2})\\b`, "i").exec(text);
  const numbers = /\b(\d{1,2})\/(\d{1,2})\b/.exec(text);
  const month = named ? months.indexOf(named[1].toLowerCase()) : numbers ? Number(numbers[1]) - 1 : -1;
  const day = Number(named?.[2] ?? numbers?.[2]);
  if (month < 0 || month > 11 || !(day >= 1 && day <= 31)) return dayIn(text, now);
  const today = localDay(now);
  const on = (year: number) => isoDay(Date.UTC(year, month, day));
  const iso = on(now.getFullYear());
  if (utc(iso).getUTCDate() !== day) return null; // February 30
  return iso < today ? on(now.getFullYear() + 1) : iso;
}

// ───────── Starting ─────────

const morning = (date: string, state: Shift["state"] = "on"): Shift => ({ date, from: "6:30 AM", to: "2 PM", hours: 7.5, state });
const evening = (date: string, state: Shift["state"] = "on"): Shift => ({ date, from: "2 PM", to: "7 PM", hours: 5, state });
const weekend = (date: string, state: Shift["state"] = "on"): Shift => ({ date, from: "7 AM", to: "2 PM", hours: 7, state });

export function newDay(person: string, outlet: string, now: Date): StaffState {
  const date = localDay(now);
  const monday = add(mondayOf(date), 7);
  const s: StaffState = {
    person,
    outlet,
    date,
    day: "new",
    chats: { shifts: [], stock: [], deliveries: [], team: [] },
    read: { shifts: 0, stock: 0, deliveries: 0, team: 0 },
    today: morning(date),
    // On a Sunday tomorrow is already next week, which starts with a morning.
    next: add(date, 1) === monday ? morning(monday) : evening(add(date, 1)),
    week: [morning(monday, "asked"), evening(add(monday, 1), "asked"), morning(add(monday, 3), "asked"), weekend(add(monday, 5), "asked")],
    off: [],
    tasks: [],
    later: [],
    expect: "",
    n: 0,
  };
  const at = now.getTime();
  put(s, "stock", { who: "korefi", text: "I’ll ask when it’s time to count." }, at);
  put(s, "deliveries", { who: "korefi", text: "I’ll tell you when an order is due." }, at);
  put(s, "shifts", { who: "korefi", text: `Hi ${first(s)}. Next week’s shifts will come here. Ask me about your shifts, a day off, or how we do things.` }, at);
  put(s, "team", { who: MANAGER, text: `Welcome, ${first(s)}!` }, at);
  s.read.stock = s.read.deliveries = 1;
  return s;
}

export const first = (s: Pick<StaffState, "person">) => s.person.split(" ")[0];
export const chatName = (s: Pick<StaffState, "outlet">, id: ChatId) => (id === "team" ? `${s.outlet} team` : CHATS[id]);
export const unread = (s: StaffState, id: ChatId) => s.chats[id].slice(s.read[id]).filter((m) => m.who !== "you").length;
export const openAsk = (s: StaffState, id: ChatId) => s.chats[id].findLast((m) => m.choices && !m.picked);
/** What to do now: the newest thing asked. Nothing once the day is over. */
export const due = (s: StaffState) => (s.day === "over" ? undefined : s.tasks.findLast((t) => !t.done));
/** KoreFi is about to answer here. */
export const typing = (s: StaffState, id: ChatId) => s.later.some((l) => l.chat === id && l.soon);
/** Every shift from today on, soonest first. */
export const shifts = (s: StaffState): Shift[] => [s.today, ...(s.week.some((x) => x.date === s.next.date) ? [] : [s.next]), ...s.week].sort((a, b) => a.date.localeCompare(b.date));
export const nextShift = (s: StaffState) => shifts(s).find((x) => x.date > s.date && (x.state === "on" || x.state === "asked")) ?? s.next;

// ───────── Writing to a chat ─────────

const REPLY = 900;
function put(s: StaffState, chat: ChatId, m: NewMsg, at: number) {
  s.chats[chat].push({ ...m, id: ++s.n, at });
}
/** KoreFi says something in a moment. */
function reply(s: StaffState, chat: ChatId, text: string, now: number, more: Partial<NewMsg> = {}, after = REPLY, then?: Then): undefined {
  s.later.push({ at: now + after, soon: after < 3_000, chat, msg: { who: "korefi", text, ...more }, then });
}
const yours = (sh: Shift, detail: string): Row => ({ shift: { ...sh }, detail });
const task = (s: StaffState, id: TaskId) => s.tasks.find((t) => t.id === id);
function begin(s: StaffState, id: TaskId) {
  s.tasks = [...s.tasks.filter((t) => t.id !== id), { id, done: false, note: "" }];
}
function finish(s: StaffState, id: TaskId, note: string) {
  const t = task(s, id);
  if (t) Object.assign(t, { done: true, note });
}

/** Delivers what's due. The same state back when nothing is. */
export function tick(was: StaffState, now: number): StaffState {
  if (!was.later.some((l) => l.at <= now)) return was;
  const s = structuredClone(was);
  // In order, and again until nothing is left: a delivery can set off another.
  for (;;) {
    s.later.sort((a, b) => a.at - b.at);
    if (!s.later.length || s.later[0].at > now) return s;
    const l = s.later.shift()!;
    if (l.then === "team-take") {
      const open = openAsk(s, "team");
      if (!open) continue;
      open.picked = "Finn York";
      put(s, "team", { who: "Finn York", text: "I can do it" }, l.at);
      reply(s, "team", `Thanks Finn, it’s yours. ${MANAGER} can see it too.`, l.at, {}, 1_500);
      continue;
    }
    if (l.then) {
      const { covered, by } = l.then;
      for (const x of [s.today, s.next, ...s.week]) if (x.date === covered && x.state === "finding") Object.assign(x, { state: "covered", by });
    }
    if (l.msg) put(s, l.chat, l.msg, l.at);
  }
}

// ───────── Things that happen in a day ─────────

export const MOMENTS = [
  { id: "week", title: "Next week’s shifts", detail: "Say yes, or which one you can’t do" },
  { id: "call", title: "KoreFi calls you", detail: "About shifts you haven’t answered" },
  { id: "checklist", title: "You’re opening today", detail: "Tick off the opening checklist" },
  { id: "count", title: "Time to count the stock", detail: "By call, voice note or typing" },
  { id: "delivery", title: "The milk delivery is due", detail: "Send a photo, or check it yourself" },
  { id: "buy", title: "Something is running low", detail: "Espresso beans, before the next delivery" },
  { id: "cover", title: "Someone is sick", detail: "KoreFi asks you to cover" },
  { id: "team", title: "A shift needs cover", detail: "KoreFi asks the whole team" },
  { id: "end", title: "Your shift ends", detail: "What you did, and when you’re next on" },
] as const;
export type MomentId = (typeof MOMENTS)[number]["id"];
export type Alert = { chat: ChatId; title: string; body: string };

export const OPENING = ["Switch on the machine and grinder", "Check fridges read 41°F or below", "Check the bakery delivery", "Dial in espresso", "Fill milk, cups and lids", "Set out the pastry case", "Count the cash drawer", "Unlock the door, switch on the sign"];
const ORDER = [
  { item: "Whole milk", qty: 4, units: "gallons" },
  { item: "Oat milk", qty: 4, units: "cartons" },
];

/** Starts one of them. `alert`: what a phone alert would say. */
export function moment(was: StaffState, id: Exclude<MomentId, "call">, now: Date): { state: StaffState; alert: Alert } {
  const s = structuredClone(was);
  const t = now.getTime();
  const name = first(s);
  // Started again: only the newest one can be answered.
  const close = (chat: ChatId, ...asks: string[]) => s.chats[chat].forEach((m) => m.choices && !m.picked && asks.includes(m.ask!) && (m.picked = "-"));
  const done = (alert: Alert) => ({ state: s, alert });
  if (id !== "week" && id !== "end" && s.day !== "on") {
    s.day = "on";
    Object.assign(s.today, { state: "on", by: undefined });
  }
  switch (id) {
    case "week": {
      const monday = s.week[0].date;
      close("shifts", "week", "which", "instead");
      s.week = [morning(monday, "asked"), evening(add(monday, 1), "asked"), morning(add(monday, 3), "asked"), weekend(add(monday, 5), "asked")];
      begin(s, "week");
      put(s, "shifts", { who: "korefi", text: `Next week is ready, ${name}. Can you work these?`, rows: s.week.map((x) => yours(x, `Barista, ${x.hours} hours`)), ask: "week", choices: [{ id: "yes", label: "Yes, all 4" }, { id: "no", label: "I can’t work them all" }] }, t);
      return done({ chat: "shifts", title: "Your shifts for next week", body: `4 shifts, starting ${weekday(monday)}. Can you work them?` });
    }
    case "checklist":
      close("shifts", "opening", "opening-sure");
      begin(s, "checklist");
      put(s, "shifts", { who: "korefi", text: `Good morning, ${name}. You’re opening today. Tick these off as you go.`, tasks: OPENING.map((text) => ({ text, done: false })), ask: "opening", choices: [{ id: "yes", label: "All done" }] }, t);
      return done({ chat: "shifts", title: "You’re opening today", body: `${OPENING.length} things to tick off.` });
    case "count":
      close("stock", "count", "odd", "empty", "again", "size", "rest", "carry-on");
      begin(s, "count");
      put(s, "stock", { who: "korefi", text: `${now.getHours() < 12 ? "Morning" : "Hi"} ${name}. ${dailyCount(s.date)}: tell me what you have, in any order. Type it, send a voice note, or call.` }, t);
      return done({ chat: "stock", title: "Time to count", body: `${dailyCount(s.date)}, ${STOCK_NAMES.length} items.` });
    case "delivery":
      close("deliveries", "delivery", "short", "how-many", "seen");
      begin(s, "delivery");
      put(s, "deliveries", { who: "korefi", text: "The milk delivery is due by 9 AM. When it’s here, send me a photo or check it yourself.", rows: ORDER.map((o) => ({ item: o.item, value: `${o.qty} ${o.units}` })), ask: "delivery", choices: DELIVERY }, t);
      return done({ chat: "deliveries", title: "Milk delivery due by 9 AM", body: "Send a photo when it’s here." });
    case "buy":
      close("deliveries", "buy", "bought");
      begin(s, "buy");
      put(s, "deliveries", { who: "korefi", text: "Espresso beans will run out before Wednesday’s delivery. Could you buy 1 bag nearby?", rows: [{ item: "Espresso beans", value: "1 bag" }], ask: "buy", choices: [{ id: "yes", label: "Yes, I’ll get it" }, { id: "no", label: "I can’t today" }] }, t);
      return done({ chat: "deliveries", title: "Espresso beans are running low", body: "Could you buy 1 bag nearby?" });
    case "cover": {
      const sh = freeDay(s, evening);
      close("shifts", "cover");
      begin(s, "cover");
      put(s, "shifts", { who: "korefi", text: `Omar is sick on ${weekday(sh.date)}. Could you cover the shift?`, rows: [yours(sh, `Barista, ${s.outlet}`)], ask: "cover", about: JSON.stringify(sh), choices: [{ id: "yes", label: "Yes, I can" }, { id: "no", label: "Sorry, I can’t" }] }, t);
      return done({ chat: "shifts", title: `Can you cover ${weekday(sh.date)}?`, body: `${hoursText(sh)}, ${s.outlet}.` });
    }
    case "team": {
      const sh = freeDay(s, weekend);
      close("team", "team");
      askTeam(s, sh, t, true);
      return done({ chat: "team", title: `${s.outlet} team`, body: `Can anyone cover ${weekday(sh.date)}, ${hoursText(sh)}?` });
    }
    case "end": {
      s.day = "over";
      s.tasks = s.tasks.filter((x) => x.done || x.id === "week"); // Someone else's now.
      const n = nextShift(s);
      put(s, "shifts", { who: "korefi", text: `That’s it for today, ${name}. Your next shift is ${whenIs(s, n.date)}.`, rows: [yours(n, `Barista, ${s.outlet}`)] }, t);
      return done({ chat: "shifts", title: "That’s it for today", body: `Your next shift is ${whenIs(s, n.date)}, ${hoursText(n)}.` });
    }
  }
}
const DELIVERY: Choice[] = [
  { id: "yes", label: "It’s all here" },
  { id: "no", label: "Something’s missing" },
];
const whenIs = (s: StaffState, date: string) => (date === s.date ? "today" : date === add(s.date, 1) ? "tomorrow" : `on ${weekday(date)}`);

/** The soonest day from the day after tomorrow with no shift of theirs. */
function freeDay(s: StaffState, make: (date: string) => Shift): Shift {
  let date = add(s.date, 2);
  while (s.off.includes(date) || shifts(s).some((x) => x.date === date)) date = add(date, 1);
  return make(date);
}
/** `mine`: they could take it themselves. Otherwise it's a shift they gave up. */
function askTeam(s: StaffState, sh: Shift, at: number, mine: boolean) {
  put(s, "team", { who: "korefi", text: "Can anyone cover this shift?", rows: [yours(sh, `Barista, ${s.outlet}`)], ...(mine && { ask: "team", about: JSON.stringify(sh), choices: [{ id: "yes", label: "I’ll take it" }] }) }, at);
  if (mine) return void s.later.push({ at: at + 20_000, chat: "team", then: "team-take" });
  s.later.push({ at: at + 7_000, chat: "team", msg: { who: "Finn York", text: "I can do it" } });
  reply(s, "team", `Thanks Finn, it’s yours. ${MANAGER} can see it too.`, at, {}, 9_000, { covered: sh.date, by: "Finn York" });
}

// ───────── What staff do ─────────

export type Action =
  | { do: "tap"; chat: ChatId; msg: number; choice: string }
  | { do: "text"; chat: ChatId; text: string; /** Seconds, when it was a voice note. The words are what was heard. */ voice?: number; /** Already in the chat (a voice note, waiting to be heard). */ quiet?: boolean }
  | { do: "task"; msg: number; task: number }
  | { do: "photo"; chat: ChatId; src: string }
  /** What was seen in it. Null: it couldn't be read. */
  | { do: "photo-read"; seen: { milk: number; oat: number } | null }
  | { do: "say"; chat: ChatId; text: string }
  | { do: "note"; chat: ChatId; seconds: number }
  | { do: "called"; chat: ChatId; seconds: number }
  | { do: "missed" }
  | { do: "counted"; reply: CountCallReply; /** After a call, not in the chat. */ call?: boolean }
  /** The manager has the count. `look`: whoever this is may see the manager's side. */
  | { do: "shared"; look: boolean; /** Who got it, by first name. */ to?: string; /** The Google Sheet with the count. */ sheet?: "updated" | "failed" | "off" }
  /** It didn't go through: ask again. */
  | { do: "not-shared" }
  | { do: "read"; chat: ChatId };

export function act(was: StaffState, a: Action, now: Date): Result {
  const s = structuredClone(was);
  const t = now.getTime();
  const name = first(s);
  switch (a.do) {
    case "read":
      s.read[a.chat] = s.chats[a.chat].length;
      return { state: s };
    case "task": {
      const m = s.chats.shifts.find((x) => x.id === a.msg);
      const one = !m?.picked && m?.tasks?.[a.task];
      if (one) one.done = !one.done;
      return { state: s };
    }
    case "say":
      put(s, a.chat, { who: "korefi", text: a.text }, t);
      return { state: s };
    case "note":
      put(s, a.chat, { who: "you", voice: a.seconds }, t);
      return { state: s };
    case "called":
      put(s, a.chat, { who: "you", call: a.seconds }, t);
      return { state: s };
    case "missed":
      reply(s, "shifts", "I tried to call. Answer here when you can.", t);
      return { state: s };
    case "photo":
      put(s, a.chat, { who: "you", photo: a.src }, t);
      if (a.chat !== "team" && (a.chat !== "deliveries" || !task(s, "delivery") || task(s, "delivery")!.done)) reply(s, a.chat, "There’s no delivery to check right now. I’ll ask when one is due.", t);
      return { state: s };
    case "photo-read": {
      const old = openAsk(s, "deliveries");
      if (old && old.ask !== "buy" && old.ask !== "bought") old.picked = "photo";
      if (!a.seen) return void reply(s, "deliveries", "I can’t tell from that photo. Is everything here?", t, { ask: "delivery", choices: DELIVERY }), { state: s };
      const seen = [a.seen.milk, a.seen.oat];
      const short = ORDER.map((o, i) => ({ ...o, got: seen[i] })).filter((o) => o.got < o.qty);
      const rows = ORDER.map((o, i) => ({ item: o.item, value: `${Math.min(seen[i], o.qty)} of ${o.qty}` }));
      if (!short.length) reply(s, "deliveries", "I can see everything we ordered. Is it all here?", t, { rows, ask: "delivery", choices: DELIVERY });
      else {
        const o = short[0];
        const gone = o.qty - o.got;
        const one = o.got === 1 ? o.units.slice(0, -1) : o.units;
        reply(s, "deliveries", short.length > 1 ? "Some of the whole milk and the oat milk is missing from the photo. Is that right?" : `I can see ${o.got} ${one} of ${o.item.toLowerCase()}, but we ordered ${o.qty}. ${gone === 1 ? "Is one" : `Are ${gone}`} missing?`, t, {
          rows,
          ask: "seen",
          about: short.map((x) => x.item).join(" and "),
          choices: short.length > 1 ? [{ id: "yes", label: "Yes, some is missing" }, { id: "no", label: "No, it’s all here" }] : [{ id: "yes", label: `Yes, ${gone} ${gone === 1 ? "is" : "are"} missing` }, { id: "no", label: `No, all ${o.qty} are here` }],
        });
      }
      return { state: s };
    }
    case "counted":
      counted(s, a.reply, t, !!a.call);
      return { state: s, ...(toCheck(a.reply) && { effect: { do: "sheet" } }) };
    case "shared": {
      const m = s.chats.stock.findLast((x) => x.card);
      if (!m) return { state: was };
      const all = m.card!.items.every(settled);
      m.card!.shared = t;
      m.picked ??= "yes";
      const to = a.to || MANAGER;
      if (all) finish(s, "count", `Shared with ${to}`);
      const sheet = a.sheet === "updated" ? " The Google Sheet is updated too." : a.sheet === "failed" ? " The Google Sheet may not have updated." : "";
      const text = `Shared with ${to}, and the stock is updated.${sheet} Thanks, ${name}.${all ? "" : " Send me the rest when you can."}`;
      reply(s, "stock", inLanguage(text, m.card!.lang), t, a.look ? { ask: "look", choices: [{ id: "look", label: "See what your manager sees" }] } : {});
      return { state: s };
    }
    case "not-shared": {
      const m = s.chats.stock.findLast((x) => x.ask === "count");
      if (m) m.picked = undefined;
      return { state: s };
    }
    case "tap": {
      const m = s.chats[a.chat].find((x) => x.id === a.msg);
      const c = !m?.picked && m?.choices?.find((x) => x.id === a.choice);
      if (!m || !c) return { state: was };
      put(s, a.chat, { who: "you", text: c.label }, t);
      return { state: s, effect: answer(s, a.chat, m, c, t) };
    }
    case "text": {
      const text = a.text.trim();
      if (!text) return { state: was };
      if (!a.quiet) put(s, a.chat, { who: "you", text }, t);
      if (a.chat === "team") {
        const open = openAsk(s, "team");
        if (open && /\bi(?:'|’)?(?:ll| can| will)\b.*\b(?:take|do|cover|work)\b/i.test(text)) return { state: s, effect: answer(s, "team", open, open.choices![0], t) };
        return { state: s };
      }
      const open = openAsk(s, a.chat);
      const c = open && match(text, open);
      if (open && c) return { state: s, effect: answer(s, a.chat, open, c, t) };
      if (a.chat === "stock") return { state: s, effect: { do: "count", text } };
      return { state: s, effect: read(s, a.chat, text, now, name) };
    }
  }
}

/** Which choice a typed answer means, if it's one of them. */
function match(text: string, m: Msg): Choice | undefined {
  const plain = (x: string) => x.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9: ]+/g, " ").replace(/\s+/g, " ").trim();
  const t = plain(text);
  const by = (id: string) => m.choices!.find((c) => c.id === id);
  const exact = m.choices!.find((c) => plain(c.label) === t);
  if (exact) return exact;
  if (m.ask === "how-many") return by(/^(?:none|zero|0)\b/.test(t) ? "0" : (/\b(\d+)\b/.exec(t)?.[1] ?? "-"));
  if (m.ask === "count" && /\b(?:send|share|yes|yep|yeah|correct|right|all good)\b/.test(t) && !/\b(?:no|not|wrong)\b/.test(t)) return by("yes");
  if (m.ask === "bought" && /\b(?:shelf|bought|got it|done)\b/.test(t)) return by("yes");
  if (/^(?:yes|yeah|yep|yup|sure|ok|okay|of course|no problem|all done|done|i can)\b/.test(t)) return by("yes");
  // "No, 15" is a new number, not only a no.
  if (/^(?:no|nope|nah|sorry|not)\b/.test(t) && !/\d/.test(t) && t.split(" ").length <= 5) return by("no");
  return undefined;
}

/** A choice, tapped or typed. */
function answer(s: StaffState, chat: ChatId, m: Msg, c: Choice, t: number): Effect | undefined {
  m.picked = c.id;
  s.expect = "";
  const name = first(s);
  const yes = c.id === "yes";
  const thanks = `Thanks, ${name}. I’ve told ${MANAGER}.`;
  switch (m.ask) {
    case "week":
      if (yes) {
        s.week.forEach((x) => (x.state = "on"));
        finish(s, "week", "Answered");
        reply(s, chat, `Great, ${name}. You’re on for all 4, and I’ve told ${MANAGER}.`, t);
      } else reply(s, chat, "Which one can’t you do?", t, { ask: "which", choices: [...s.week.map((x) => ({ id: x.date, label: `${weekday(x.date)}, ${hoursText(x)}` })), { id: "none", label: "None of them" }] });
      return;
    case "which":
      if (c.id !== "none") return giveUp(s, chat, c.id, t);
      s.week.forEach((x) => (x.state = "finding"));
      finish(s, "week", "Answered");
      reply(s, chat, `OK. I’ve told ${MANAGER}, and I’m finding cover for all 4.`, t);
      s.week.forEach((x, i) => s.later.push({ at: t + 9_000, chat, then: { covered: x.date, by: i % 2 ? "Finn York" : "Jasmine Chen" } }));
      return reply(s, chat, "All 4 are covered now, so you’re all set.", t, {}, 9_000);
    case "instead": {
      const gone = m.about!;
      if (c.id === "no") {
        for (const x of [s.next, ...s.week]) if (x.date === gone) Object.assign(x, { state: "covered", by: "Finn York" });
        return reply(s, chat, `That’s fine. Finn is working ${weekday(gone)}, so you’re all set.`, t);
      }
      const make = utc(c.id).getUTCDay() === 0 ? weekend : morning;
      s.week = [...s.week, make(c.id)].sort((a, b) => a.date.localeCompare(b.date));
      reply(s, chat, `Thank you, ${name}. You’re on ${weekday(c.id)}, ${hoursText(make(c.id))}.`, t);
      return reply(s, chat, `Finn is working ${weekday(gone)}, so you’re all set.`, t, {}, 9_500);
    }
    case "cover":
    case "team": {
      if (m.ask === "cover") finish(s, "cover", yes ? "You took the shift" : "You couldn’t this time");
      if (!yes) return reply(s, chat, "No problem. I’ll ask someone else.", t);
      s.week = [...s.week, JSON.parse(m.about!) as Shift].sort((a, b) => a.date.localeCompare(b.date));
      return reply(s, chat, m.ask === "team" ? `Thanks ${name}, it’s yours. ${MANAGER} can see it too.` : `Thank you, ${name}. It’s yours, and I’ve told ${MANAGER}.`, t);
    }
    case "late":
      if (c.id !== "later") return reply(s, chat, `Got it. I’ve told ${MANAGER}. See you at ${c.label.replace(/ [AP]M$/, "")}.`, t);
      s.expect = "late";
      return reply(s, chat, "OK. What time will you be in?", t);
    case "day-off":
      if (!yes) {
        s.expect = "day-off";
        return reply(s, chat, "Which day would you like instead?", t);
      }
      reply(s, chat, `I’ve asked. I’ll message you as soon as ${MANAGER} answers.`, t);
      s.off.push(m.about!);
      for (const x of [s.next, ...s.week]) if (x.date === m.about) Object.assign(x, { state: "covered", by: "Finn York" });
      return reply(s, chat, `${MANAGER} said yes. You’re off on ${fullDay(m.about!)}.`, t, {}, 8_000);
    case "opening":
    case "opening-sure": {
      const list = m.ask === "opening" ? m : s.chats.shifts.findLast((x) => x.tasks)!;
      const left = list.tasks!.filter((x) => !x.done);
      if (m.ask === "opening" && left.length) return reply(s, chat, left.length === 1 ? `“${left[0].text}” isn’t ticked. Is it done too?` : `${left.length} aren’t ticked yet. Are they done too?`, t, { ask: "opening-sure", choices: [{ id: "yes", label: "Yes, all done" }, { id: "no", label: "Not yet" }] });
      if (!yes) {
        list.picked = undefined;
        return reply(s, chat, "OK. Tick them off when they are, then tap All done.", t);
      }
      list.tasks!.forEach((x) => (x.done = true));
      finish(s, "checklist", `All ${list.tasks!.length} ticked off`);
      return reply(s, chat, `Thanks, ${name}. You’re ready to open, and I’ve told ${MANAGER}.`, t);
    }
    case "delivery":
      if (!yes) return reply(s, chat, "Which one is short?", t, { ask: "short", choices: ORDER.map((o) => ({ id: o.item, label: o.item })) });
      finish(s, "delivery", "Everything arrived");
      return reply(s, chat, thanks, t);
    case "short": {
      const o = ORDER.find((x) => x.item === c.id)!;
      return reply(s, chat, `How many ${o.units} came? We ordered ${o.qty}.`, t, { ask: "how-many", about: o.item, choices: [3, 2, 1, 0].map((n) => ({ id: String(n), label: n ? `${n} ${n === 1 ? o.units.slice(0, -1) : o.units}` : "None" })) });
    }
    case "how-many":
    case "seen":
      finish(s, "delivery", c.id === "no" ? "Everything arrived" : `${m.about!.charAt(0) + m.about!.slice(1).toLowerCase()} ${/ and /.test(m.about!) ? "were" : "was"} short. ${MANAGER} knows`);
      return reply(s, chat, thanks, t);
    case "buy":
      if (yes) return reply(s, chat, `Thanks, ${name}. Tell me when it’s on the shelf.`, t, { ask: "bought", choices: [{ id: "yes", label: "It’s on the shelf" }] });
      finish(s, "buy", "You couldn’t today");
      return reply(s, chat, "No problem. I’ll ask someone else.", t);
    case "bought":
      finish(s, "buy", "1 bag, on the shelf");
      return reply(s, chat, `Great. I’ve told ${MANAGER}.`, t);
    case "count":
      if (yes) return { do: "share" };
      if (c.id === "call") {
        s.chats.stock.pop();
        m.picked = undefined;
        return { do: "call-count" };
      }
      return reply(s, "stock", `OK, I haven’t shared it. Change a number on the card, or share it when you’re ready.`, t, { ask: "count", choices: [{ id: "yes", label: "Share it now" }] });
    case "look":
      s.chats.stock.pop();
      m.picked = undefined; // It can be looked at again.
      return { do: "see-stock" };
    case "odd":
    case "empty":
      return { do: "count", text: yes ? "Yes" : "No" };
    case "again":
      return { do: "count", text: yes ? "Add it" : "Change it" };
    case "size":
      return { do: "count", text: `${c.id} grams` };
    case "rest":
      return { do: "count", text: "That’s all" };
    case "carry-on":
      s.chats.stock.pop();
      m.picked = undefined;
      return { do: "call-count" };
  }
}

/** Finds someone else for a shift, and offers another day when it's next week's. */
function giveUp(s: StaffState, chat: ChatId, date: string, t: number): undefined {
  const sh = shifts(s).find((x) => x.date === date && (x.state === "on" || x.state === "asked"))!;
  const next = s.week.some((x) => x.state === "asked");
  sh.state = "finding";
  if (next) {
    s.week.forEach((x) => x.state === "asked" && (x.state = "on"));
    finish(s, "week", "Answered");
  }
  askTeam(s, sh, t, false);
  const monday = s.week[0].date;
  const free = [add(mondayOf(monday), 2), add(mondayOf(monday), 6)].filter((d) => d !== date && !s.off.includes(d) && !shifts(s).some((x) => x.date === d));
  if (date < mondayOf(monday) || !free.length) {
    reply(s, chat, `No problem. I’ve told ${MANAGER} and I’m finding cover.`, t);
    return void reply(s, chat, `Finn is working ${weekday(date)}, so you’re all set.`, t, {}, 9_500);
  }
  return void reply(s, chat, `No problem. I’ve told ${MANAGER} and I’m finding cover. Could you do ${free.length > 1 ? "one of these" : "this one"} instead?`, t, {
    ask: "instead",
    about: date,
    choices: [...free.map((d) => ({ id: d, label: `${weekday(d)}, ${hoursText(utc(d).getUTCDay() === 0 ? weekend(d) : morning(d))}` })), { id: "no", label: "Not next week" }],
  });
}

/** Anything typed or said that isn't an answer to a question. */
function read(s: StaffState, chat: ChatId, text: string, now: Date, name: string): Effect | undefined {
  const t = now.getTime();
  const low = text.toLowerCase().replace(/’/g, "'");
  const expect = s.expect;
  s.expect = "";
  if (expect === "late") {
    const at = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap]m)?\b/.exec(low);
    if (at && Number(at[1]) >= 1 && Number(at[1]) <= 12) return void reply(s, chat, `Got it. I’ve told ${MANAGER}. See you at ${at[1]}${at[2] ? `:${at[2]}` : ""}.`, t);
    s.expect = "late";
    return void reply(s, chat, "What time will you be in? Like 7:30.", t);
  }
  const says = parseStaff(text.replace(/’/g, "'"), now);
  const day = dateIn(low, now);
  const mine = (d: string | null) => d && shifts(s).find((x) => x.date === d && (x.state === "on" || x.state === "asked"));

  // Asking how it works isn't saying it.
  if (/\bif i(?:'m| am)\b.*\b(?:sick|late)\b/.test(low)) return void reply(s, chat, `Tell me here as soon as you know, like “I’m sick today” or “I’m running late”. I’ll tell ${MANAGER}, and find cover if you need it.`, t);
  if (says?.do === "day-off" || expect === "day-off") {
    if (!day) {
      s.expect = "day-off";
      return void reply(s, chat, "Which day would you like off? Like January 8.", t);
    }
    return void askDayOff(s, chat, day, t);
  }
  if (/\b(?:running|run|be|i'm|am|bit|little) (?:\w+ )?late\b/.test(low) && !low.includes("?")) {
    if (s.day === "over" || s.day === "sick") return void reply(s, chat, `You’re not on again until ${whenIs(s, nextShift(s).date).replace(/^on /, "")}, ${nextShift(s).from}.`, t);
    return void reply(s, chat, `Thanks for telling me. Your shift starts at ${s.today.from}. When will you be in?`, t, { ask: "late", choices: [{ id: "15", label: later(s.today.from, 15) }, { id: "30", label: later(s.today.from, 30) }, { id: "later", label: "Later than that" }] });
  }
  if (says?.do === "cant" || says?.do === "swap" || expect === "cant" || /\bcan't (?:do|work|make)\b/.test(low)) {
    const sick = says?.do === "cant" && says.sick;
    const when = day ?? (sick ? s.date : null);
    if (!when) {
      s.expect = "cant";
      return void reply(s, chat, "Which day can’t you do?", t);
    }
    // "Saturday" is this week's; the shift is next week's.
    // And on a Monday, "Monday" is next week's too: today is "today".
    const named = when === s.date && !sick && new RegExp(`\\b${weekday(when).toLowerCase()}\\b(?!,? \\w+ \\d)`).test(low);
    const sh = (named && mine(add(when, 7))) || mine(when) || mine(add(when, 7));
    if (!sh) return void reply(s, chat, `You don’t have a shift ${whenIs(s, when)}, so there’s nothing to cover.`, t);
    if (sh.date !== s.date) return giveUp(s, chat, sh.date, t);
    sh.state = "finding";
    if (sick) s.day = "sick";
    askTeam(s, sh, t, false);
    reply(s, chat, sick ? `Sorry to hear that, ${name}. I’ve told ${MANAGER} and I’m finding cover for today. Get well soon.` : `No problem. I’ve told ${MANAGER} and I’m finding cover for today.`, t);
    return void reply(s, chat, "Finn is working your shift today, so you’re all set.", t, {}, 9_500);
  }
  if (/\b(?:when|what)\b.*\b(?:my|next|first)\b.*\bshifts?\b|\bwhen (?:do|am) i (?:work|on|in)\b/.test(low)) {
    const n = s.day === "new" ? s.today : nextShift(s);
    return void reply(s, chat, `${s.day === "new" ? "Your first shift is" : "You’re next on"} ${whenIs(s, n.date)}, ${hoursText(n)}.`, t, { rows: [yours(n, `Barista, ${s.outlet}`)] });
  }
  if (/\bopen (?:up|the (?:shop|store|cafe|restaurant))\b/.test(low)) return void reply(s, chat, `${OPENING.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n\nOn days you open, I’ll send these to tick off.`, t);
  if (/^(?:ok(?:ay)?|thanks?|thank you|thx|great|cool|bye|see you|got it)\b/.test(low) && !low.includes("?")) return;
  return { do: "guide", chat, text };
}

/** Asks about a day off, from the chat or the date picker. */
function askDayOff(s: StaffState, chat: ChatId, day: string, t: number): undefined {
  if (day <= s.date) {
    s.expect = "day-off";
    return reply(s, chat, "It has to be a day after today. Which day would you like?", t);
  }
  const sh = shifts(s).find((x) => x.date === day && (x.state === "on" || x.state === "asked"));
  reply(s, chat, sh ? `You’re on ${hoursText(sh)} that day. Shall I ask ${MANAGER}? If it’s a yes, I’ll find cover.` : `You don’t have a shift that day yet. Shall I ask ${MANAGER}?`, t, { ask: "day-off", about: day, choices: [{ id: "yes", label: `Yes, ask ${MANAGER}` }, { id: "no", label: "Change the day" }] });
}
export const cantText = (iso: string) => `I can’t do ${fullDay(iso)}`;
export const dayOffText = (iso: string) => `Can I have ${fullDay(iso)} off?`;

// ───────── The stock count ─────────

export const withUnit = (i: CountCallItem, n: number) => i.packs ? countText(i, n) : `${n}${i.unit ? ` ${n === 1 ? i.unit : i.units}` : ""}`;
export const countRows = (items: CountCallItem[]): Row[] => items.map((i) => ({ item: i.name, value: i.na ? "Not today" : i.count == null ? "Not counted" : withUnit(i, i.count) }));

/** "Give me the list", "what's left?" */
const LIST = /^(?!.*\b(?:on|isn.t) the list\b)(?:.*\blist\b|.*\b(?:what|which)\b.*\b(?:left|missing|items|remaining)\b)/i;

/** Over, or everything has a number: it's shown as a card. */
const toCheck = (r: CountCallReply) => r.done || r.checking || (r.end && r.items.some(settled));
/** What the count's reply (lib/moncafe/countCall) looks like in the chat. */
const inEnglish = reply;
function counted(s: StaffState, r: CountCallReply, t: number, call: boolean) {
  // KoreFi's own words in the language they're counting in.
  const reply: typeof inEnglish = (st, chat, text, ...more) => inEnglish(st, chat, r.lang === "en" ? text : inLanguage(text.replace(/’/g, "'"), r.lang), ...more);
  s.chats.stock.forEach((m) => m.choices && !m.picked && (m.picked = "-"));
  const n = r.items.length;
  const got = r.items.filter(settled).length;
  const odd = r.items.find((i) => i.odd != null);
  // The count as a card. It goes in the Google Sheet by itself, and to the manager only after a yes. Also for part of it, once they've finished without the rest.
  if (toCheck(r)) {
    // Changed since: the new card takes the place of the one that wasn't shared.
    const old = (m: Msg) => m.card && !m.card.shared;
    s.read.stock -= s.chats.stock.slice(0, s.read.stock).filter(old).length;
    s.chats.stock = s.chats.stock.filter((m) => !old(m));
    s.later = s.later.filter((l) => !(l.chat === "stock" && l.msg?.card));
    const all = got === n;
    const text = all ? `Here’s your count. If it looks right, can I share it with your manager?` : `You counted ${got} of ${n}. Can I share that with your manager?`;
    return reply(s, "stock", text, t, {
      card: { outlet: r.outlet, lang: r.lang, items: r.items, notes: r.notes },
      ask: "count",
      choices: [{ id: "yes", label: "Yes, share it with your manager" }, ...(all || !call ? [] : [{ id: "call", label: "Carry on the call" }]), { id: "no", label: "Not yet" }],
    });
  }
  if (odd && !call) {
    const most = /usually have up to ([\d.,]*\d)/.exec(r.answer)?.[1];
    const things = odd.unit ? `${odd.units} of ${odd.name.toLowerCase()}` : odd.name.toLowerCase();
    return reply(s, "stock", `Did you say ${odd.packs ? `${withUnit(odd, odd.odd!)} of ${odd.name.toLowerCase()}` : `${odd.odd} ${things}`}?${most ? ` You usually have up to ${most}.` : ""}`, t, { rows: [{ item: odd.name, value: withUnit(odd, odd.odd!) }], ask: "odd", choices: [{ id: "yes", label: `${countText(odd, odd.odd!)} is right` }, { id: "no", label: "Say it again" }] });
  }
  // So many, but of which packs? Also when they hung up without saying.
  const unsized = r.whichSize != null && r.items.find((i) => i.key === r.asking);
  const which = unsized ? `${r.whichSize} ${unsized.name.toLowerCase()}. Which pack size?` : "";
  const sizes = { ask: "size", choices: (unsized && unsized.packs?.sizes || []).map((g) => ({ id: String(g), label: `${gramsText(g)} g` })) };
  if (call && unsized) return reply(s, "stock", which, t, sizes);
  if (r.end && !call) return reply(s, "stock", `I’ve saved what you counted. Send me the rest when you can.`, t);
  if (call) return reply(s, "stock", `I’ve saved what you counted. Carry on when you’re ready.`, t, { ask: "carry-on", choices: [{ id: "call", label: "Carry on the call" }] });
  if (!r.listing) return reply(s, "stock", r.answer, t);
  // They send the list in any order, a few or all at once. What was just heard is shown, to catch a mistake.
  const heard = r.heard.trim();
  const rows = countRows(r.items.filter((i) => heard && settled(i) && i.said === heard));
  const left = r.items.filter((i) => !settled(i));
  const names = left.map((i) => i.name.toLowerCase());
  const still = `Still to count: ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}.`;
  // They said that's all.
  if (r.rest && r.answer.startsWith("I still need")) return reply(s, "stock", still, t, { ...(rows.length && { rows }), ask: "rest", choices: [{ id: "finish", label: "Finish without the rest" }] });
  const waiting = left.find((i) => i.key === r.asking);
  const ask = waiting && `How many ${waiting.packs ? "packs of " : waiting.units ? `${waiting.units} of ` : ""}${waiting.name.toLowerCase()}?`;
  const next = ask ?? (left.length > 4 ? "" : still);
  const more = rows.length ? { rows } : {};
  if (!rows.length && LIST.test(heard)) return reply(s, "stock", `Here’s the list. Send me ${got ? "the rest" : "the numbers"} in any order.`, t, { rows: countRows([...left, ...r.items.filter(settled)]) });
  if (r.empty) return reply(s, "stock", r.answer, t, { ...more, ask: "empty", choices: [{ id: "yes", label: "Yes, zero" }, { id: "no", label: "No" }] });
  if (unsized) return reply(s, "stock", r.answer.includes("Which pack size?") ? r.answer : which, t, { ...more, ...sizes });
  // Counted already: more of it, or a different number?
  if (r.again != null) {
    const n = countText(r.items.find((i) => i.key === r.asking) ?? {}, r.again);
    return reply(s, "stock", r.answer, t, { ...more, ask: "again", choices: [{ id: "yes", label: `Add ${n}` }, { id: "no", label: `Change to ${n}` }] });
  }
  // A question from KoreFi, or an answer to theirs. "I still need…" is only the way back to the list after an odd number.
  if (r.answer && !/^(?:OK\. )?I still need/.test(r.answer)) return reply(s, "stock", r.answer, t, more);
  if (!rows.length && !r.answer && heard) return reply(s, "stock", ask ?? "I didn’t find a count in that. Send the item and how many, like “tofu 7”.", t);
  reply(s, "stock", `${heard ? "Got it" : "Changed it"}.${next && ` ${next}`}`, t, more);
}

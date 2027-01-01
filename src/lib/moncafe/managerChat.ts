// The manager's chats with KoreFi in the phone app: Shifts and Stock. What needs them is also said there, and simple
// questions are answered here, from what's already on the phone; the server answers the rest (api/moncafe/manager/ask).
// Rules only, no React: tested by scripts/moncafe-manager-chat-test.ts.
import { matchName } from "./inventory";
import { casesText, firstName, nextWeek, orderLines, outletsNextWeek, outletsToday, requestText, type ManagerState } from "./managerPractice";
import type { ManagerShiftAction } from "./managerShifts";
import { dayOfMonth, weekday, type Msg } from "./staffPractice";
import { isLowLine, orderOf, stockAmount, type OutletStock, type StockLine } from "./stock";

export const MANAGER_CHATS = { shifts: "Shifts", stock: "Stock" } as const;
export type ManagerChatId = keyof typeof MANAGER_CHATS;
/** `about`: what it opens. `does`: what each choice does in the schedule. */
export type ManagerMsg = Msg & { does?: Record<string, ManagerShiftAction> };
export type ManagerChats = { nextId: number; msgs: Record<ManagerChatId, ManagerMsg[]>; /** How many of each have been read. */ read: Record<ManagerChatId, number>; /** What's been said already, so nothing is said twice. */ told: string[] };
export type Told = { key: string; chat: ManagerChatId; text: string; /** The button that opens it. */ go?: string; /** Today asks about it too, so it isn't news here. */ quiet: boolean };

export function newChats(name: string, now: number): ManagerChats {
  const hi = (id: number, text: string): ManagerMsg => ({ id, who: "korefi", at: now, text });
  return {
    nextId: 3,
    msgs: { shifts: [hi(1, `Hi ${firstName(name)}. Ask me who’s working, who can cover, or who hasn’t answered.`)], stock: [hi(2, `Hi ${firstName(name)}. Ask me what’s low or how much is left. I’ll tell you when staff share a count.`)] },
    read: { shifts: 1, stock: 1 },
    told: [],
  };
}
export const unreadIn = (c: ManagerChats, id: ManagerChatId) => c.msgs[id].slice(c.read[id]).filter((m) => m.who !== "you").length;
export const readChat = (c: ManagerChats, id: ManagerChatId): ManagerChats => (c.read[id] === c.msgs[id].length ? c : { ...c, read: { ...c.read, [id]: c.msgs[id].length } });
const MOST = 200;
export function put(c: ManagerChats, id: ManagerChatId, m: Omit<ManagerMsg, "id" | "at">, now: number): ManagerChats {
  const all = [...c.msgs[id], { ...m, id: c.nextId, at: now }];
  const drop = Math.max(0, all.length - MOST);
  return { ...c, nextId: c.nextId + 1, msgs: { ...c.msgs, [id]: all.slice(drop) }, read: { ...c.read, [id]: Math.max(0, c.read[id] - drop) } };
}
export const pick = (c: ManagerChats, id: ManagerChatId, msg: number, choice: string | undefined): ManagerChats => ({ ...c, msgs: { ...c.msgs, [id]: c.msgs[id].map((m) => (m.id === msg ? { ...m, picked: choice } : m)) } });

/** KoreFi says what's new, once each. The same chats back when nothing is. */
export function tell(was: ManagerChats, items: Told[], now: number): ManagerChats {
  let c = was;
  for (const t of items) {
    if (c.told.includes(t.key)) continue;
    const read = c.read[t.chat] === c.msgs[t.chat].length;
    c = put(c, t.chat, { who: "korefi", text: t.text, ...(t.go && { about: t.key, choices: [{ id: "open", label: t.go }] }) }, now);
    c = { ...c, told: [...c.told, t.key].slice(-MOST) };
    if (t.quiet && read) c = readChat(c, t.chat);
  }
  return c;
}

// ───────── Answers from what's on the phone ─────────

const list = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const plain = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9& ]+/g, " ");
const has = (n: number, i: StockLine) => stockAmount(i, n);
const least = (i: StockLine) => (i.grams ? stockAmount(i, i.low!) : i.low);
const NUMBERS = /^(?:\d+(?:st|nd|rd|th)?|and|the)$/;
/** The outlet a question names, also by one of its words ("Cicero"). */
export const outletIn = (q: string, outlets: string[]) => {
  const words = plain(q).split(" ");
  return outlets.find((o) => plain(q).includes(plain(o))) ?? outlets.find((o) => plain(o).split(/[ &]+/).some((w) => w.length > 3 && !NUMBERS.test(w) && words.includes(w)));
};

/** "What’s low?", "How much tofu is left?", "Who counted?". Null: it needs the server. */
export function stockAnswer(q: string, all: OutletStock[], when: (iso: string) => string): string | null {
  const t = plain(q);
  // "How do we…" and "should we…" need more than a number.
  if (/\bhow (?:do|to|does|should)\b|\bshould\b|\bwhy\b|\brecipe\b/.test(t)) return null;
  const asksLow = /\b(?:low|running out|run out|to order|need to order|short)\b/.test(t);
  const asksWho = /\bwho\b.*\bcount|\bwhen\b.*\bcount|\blast count|\bcounted\b/.test(t);
  const asksLeft = /\b(?:how (?:much|many)|left|have|stock of|any|enough|whats the)\b/.test(t);
  if (!asksLow && !asksWho && !asksLeft) return null;
  if (!all.length) return "No count has been shared yet. I’ll tell you as soon as one is.";
  const at = outletIn(q, all.map((o) => o.outlet));
  const some = at ? all.filter((o) => o.outlet === at) : all;
  const several = some.length > 1;
  const items = all[0].items;
  const exact = items.filter((i) => t.includes(plain(i.name)));
  const named = exact.length ? exact : items.filter((i) => plain(i.name).split(" ").some((w) => w.length > 3 && w !== "thai" && w !== "fried" && t.split(" ").some((x) => x === w || x === `${w}s`)));
  const item = named.length === 1 ? named[0] : named.length ? undefined : asksLeft ? matchName(t.replace(/\b(?:how|much|many|is|are|left|we|do|have|any|there|the|of|at|in|stock|whats|enough)\b/g, " ").replace(/\s+/g, " ").trim(), items, (i) => i.name) : undefined;
  if (named.length > 1 && !asksLow) return some.map((o) => `${several ? `${o.outlet}: ` : ""}${list(named.map((n) => o.items.find((i) => i.key === n.key)!).map((i) => `${i.name.toLowerCase()} ${i.count == null ? "not counted" : has(i.count, i)}`))}.`).join("\n");
  if (item)
    return some
      .map((o) => {
        const i = o.items.find((x) => x.key === item.key);
        if (!i || i.count == null) return `${several ? `${o.outlet}: ` : ""}${item.name} hasn’t been counted.`;
        return `${several ? `${o.outlet}: ` : ""}${has(i.count, i)} of ${i.name.toLowerCase()}, counted ${when(i.at)}.${isLowLine(i) ? ` That’s low: the minimum is ${least(i)}.` : ""}`;
      })
      .join("\n");
  if (/\border\b/.test(t)) {
    const said = some.map((o) => {
      const done = orderOf(o);
      if (done) return `${o.outlet}: approved by ${firstName(done.by)}, ${list(done.lines.map((l) => `${l.name.toLowerCase()} (${l.amount})`))}.`;
      const l = orderLines(o).filter((x) => x.cases);
      return `${o.outlet}: ${l.length ? `${list(l.map((x) => `${x.line.name.toLowerCase()} (${casesText(x, x.cases)})`))}, to approve` : "nothing to order"}.`;
    });
    return said.join("\n");
  }
  if (asksLow) {
    const low = some.map((o) => ({ o, l: o.items.filter(isLowLine) })).filter((x) => x.l.length);
    if (!low.length) return `Nothing is low${at ? ` at ${at}` : several ? "" : ` at ${some[0].outlet}`} in the last count.`;
    return low.map(({ o, l }) => `${o.outlet}: ${list(l.map((i) => `${i.name.toLowerCase()} (${has(i.count!, i)}, minimum ${least(i)})`))}.`).join("\n");
  }
  if (asksWho) return some.map((o) => `${firstName(o.by)} counted ${o.outlet} ${when(o.at)}, ${o.counted} of ${o.items.length} items.`).join("\n");
  return null;
}

/** The practice day's answers about shifts: made up, like the day. */
export function practiceShiftAnswer(q: string, s: ManagerState): string {
  const t = plain(q);
  const help = "In practice I can tell you who’s late, what’s open next week, who hasn’t answered, and what staff have asked for.";
  if (/\b(?:late|not in|isnt in|in today|working|whos in|who is in|whos on|on today)\b/.test(t)) {
    const now = outletsToday(s);
    const late = now.find((o) => o.late);
    return late ? `${late.name}: ${late.value} are in. ${late.detail}.${now.length > 1 ? " Everyone is in at your other outlets." : ""}` : `Everyone is in at ${now.length > 1 ? `all ${now.length} outlets` : now[0].name}.`;
  }
  if (/\b(?:request|requests|swap|day off|days off|asked)\b/.test(t)) {
    const left = s.requests.filter((r) => !r.answer);
    return left.length ? `Nora has asked for ${list(left.map((r) => `${r.id === "swap" ? "a swap" : "a day off"} on ${weekday(r.date)} ${dayOfMonth(r.date)}${r.id === "swap" ? ` (${requestText(r).detail})` : ""}`))}.` : "Nobody is waiting for an answer.";
  }
  if (/\b(?:answered|replied|reply|replies|confirmed|said yes)\b/.test(t)) return !s.week || s.week.state === "ready" ? "Next week’s invites haven’t gone out yet." : s.week.state === "invited" ? "I’ve just asked everyone. I’ll tell you who hasn’t answered." : s.week.omar === "covered" ? "Everyone has a plan. Omar’s 4 shifts are covered." : "12 of 13 said yes. Omar hasn’t answered.";
  if (/\b(?:next week|open|cover|filled|empty|gap|gaps|friday)\b/.test(t)) {
    if (!s.week) return "Next week isn’t planned yet.";
    const open = outletsNextWeek(s).filter((o) => o.open);
    return open.length ? `Next week, ${nextWeek(s)}: ${open.map((o) => `${o.name} has ${o.detail.toLowerCase().includes("asking") ? "1 open shift on Friday, and I’m asking Finn" : "1 open shift on Friday, 2–7 PM. Finn, Tessa and Gia are free"}`).join(". ")}.` : `Next week, ${nextWeek(s)}, is fully staffed.`;
  }
  return help;
}

/** Which chat a question asked from anywhere belongs in. */
export const chatFor = (q: string, items: string[]): ManagerChatId =>
  /\b(?:shift|shifts|schedule|staff|who can|cover|sick|late|day off|swap|invite|answered)\b/.test(plain(q)) ? "shifts" : /\b(?:stock|count|counted|low|order|minimum|left|recipe|make|supplier|delivery)\b/.test(plain(q)) || items.some((n) => plain(n).split(" ").some((w) => w.length > 3 && plain(q).split(" ").includes(w))) ? "stock" : "shifts";

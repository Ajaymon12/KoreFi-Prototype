// The manager's practice day in the phone app (/mobile): what KoreFi brings them, and what happens when they answer.
// The stock is real (counts staff shared, lib/moncafe/stock). Shifts, requests and deliveries are made up, and nothing is
// sent to anyone. Rules only, no React: tested by scripts/moncafe-manager-practice-test.ts. Design: Figma 865:18815 (3 and 4).

import { arrivesOn, DEFAULT_DELIVERY, dayText } from "./delivery";
import { fmtNum, matchName } from "./inventory";
import { dailyCount, dayOfMonth, mondayOf, weekday } from "./staffPractice";
import type { TeamView } from "./people";
import { isLowLine, orderOf, type OutletStock, type StockLine } from "./stock";
import { COUNT_ITEMS } from "./stockList";
import { DAY, isoDay, weekLabel } from "./time";

export const MANAGER_OUTLETS = ["Hyde Park", "71st & Western", "79th & Cicero", "87th & Stoney", "Chicago & Halsted"];
const SHIFTS = 44;
/** Marcus's staff, for the look from the practice day. */
export const PRACTICE_TEAM: TeamView = {
  outlets: MANAGER_OUTLETS,
  staff: [
    ["Dean Ito", "Hyde Park"], ["Finn York", "Hyde Park", "71st & Western"], ["Gia Bauer", "87th & Stoney"], ["Hugo Ito", "87th & Stoney"], ["Nora Kim", "Hyde Park"], ["Omar Haddad", "Hyde Park", "79th & Cicero"], ["Tessa Boyd", "Hyde Park", "71st & Western"],
  ].map(([name, ...outlets]) => ({ name, outlets, invited: false })),
};
/** Who can take Friday's open shift. */
export const FREE = [
  { name: "Finn York", detail: "Free, 24 hours with this shift" },
  { name: "Tessa Boyd", detail: "Free, 29 hours with this shift" },
  { name: "Gia Bauer", detail: "From 87th & Stoney, $26 ride" },
];
/** Who can come from another outlet today. */
export const NEARBY = [
  { name: "Gia Bauer", detail: "87th & Stoney, $26 ride there and back" },
  { name: "Hugo Ito", detail: "87th & Stoney, $26 ride there and back" },
];

export type Answer = "" | "yes" | "no";
export type Request = { id: "swap" | "off"; date: string; answer: Answer };
/** `fill`: Friday's open shift. */
export type Week = { state: "ready" | "invited" | "replies" | "done"; fill: "open" | "asking" | "filled"; omar: "" | "cover" | "covered" | "call" };
/** `asking`: the team at the outlet. `nobody`: they all said no. `away`: asking the other outlet. */
export type Late = { state: "asking" | "nobody" | "away" | "covered" | "short" | "mine"; at: number };
export type Delivery = { item: string; state: "short" | "sent" | "left" };
/** What was ordered from one count: cases by item. */
export type Order = { at: number; cases: Record<string, number> };
type Later = { at: number; do: "filled" | "replies" | "omar" | "nobody" | "gia" };
export type Alert = { to: Place; title: string; body: string };
export type Place = "week" | "replies" | "late" | "requests" | "delivery" | "stock";
export type ManagerState = {
  name: string;
  outlets: string[];
  date: string;
  week: Week | null;
  late: Late | null;
  requests: Request[];
  delivery: Delivery | null;
  /** By the count's id. */
  orders: Record<string, Order>;
  /** Counts they've looked at, by id and time: a correction is new again. */
  seen: string[];
  /** A made-up count, for trying the order when nobody has shared one. */
  sample: OutletStock | null;
  /** What they've done today, newest first. */
  log: { at: number; text: string }[];
  later: Later[];
};

export type ManagerMoment = "count" | "late" | "requests" | "delivery" | "week";
export const MANAGER_MOMENTS: { id: ManagerMoment; title: string; detail: string }[] = [
  { id: "count", title: "A count comes in", detail: "A sample one. Real ones come when staff share a count" },
  { id: "late", title: "Someone is late", detail: "KoreFi has already messaged and called" },
  { id: "requests", title: "Staff ask for something", detail: "A swap and a day off" },
  { id: "delivery", title: "A delivery is short", detail: "What staff found when they checked it" },
  { id: "week", title: "Next week is ready", detail: "One shift is still open" },
];

export type ManagerAction =
  | { do: "ask-fill" }
  | { do: "invite" }
  | { do: "omar"; how: "cover" | "call" }
  | { do: "late"; how: "away" | "short" | "mine" }
  | { do: "answer"; id: Request["id"]; yes: boolean }
  | { do: "delivery"; send: boolean }
  | { do: "order"; stock: OutletStock; cases: Record<string, number> }
  | { do: "seen"; stock: OutletStock };

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const add = (iso: string, days: number) => isoDay(utc(iso) + days * DAY);
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
/** The outlet the made-up events are at. */
export const homeOutlet = (s: ManagerState) => s.outlets[0];
export const nextMonday = (s: ManagerState) => add(mondayOf(s.date), 7);
export const nextWeek = (s: ManagerState) => weekLabel(utc(nextMonday(s)));
export const stockKey = (o: OutletStock) => `${o.id} ${o.at}`;

export function newManager(name: string, outlets: string[], date: string): ManagerState {
  return { name, outlets: outlets.length ? outlets : MANAGER_OUTLETS, date, week: null, late: null, requests: [], delivery: null, orders: {}, seen: [], sample: null, log: [], later: [] };
}

// ───────── What happens ─────────

function sampleCount(outlet: string, at: string): OutletStock {
  const counts: Record<string, number> = { "Vegetable oil": 3, "Fried shallot": 8, "Fried garlic": 5, "Ground pork": 1, Tofu: 16, Cilantro: 3, "Thai basil": 1.5, "Bell pepper": 2, "Thai green chilli": 1, "Raw chicken breast": 3, "Raw chicken thigh": 12 };
  return {
    outlet, id: `sample-${at}`, by: "Nora Kim", at, counted: COUNT_ITEMS.length, notes: ["The kitchen needs cornstarch"],
    items: COUNT_ITEMS.map((i) => ({ i, unit: i.unit.replace(/\s*\(.*\)/, "") })).map(({ i, unit }) => ({ key: i.key, name: i.name, unit, units: `${unit}s`, place: i.place ?? "", low: i.low ?? null, count: counts[i.name] ?? 1, at, was: null, na: false, ...(i.sizes && { grams: i.per }) })),
  };
}

/** Something comes in for the manager. */
export function managerMoment(was: ManagerState, id: ManagerMoment, now: Date): { state: ManagerState; alert: Alert } {
  const s = structuredClone(was);
  const t = now.getTime();
  const home = homeOutlet(s);
  const drop = (...what: Later["do"][]) => (s.later = s.later.filter((l) => !what.includes(l.do)));
  switch (id) {
    case "count":
      s.sample = sampleCount(home, now.toISOString());
      return { state: s, alert: { to: "stock", title: `Nora counted ${home}`, body: `3 items are low. ${dailyCount(s.date)}` } };
    case "late":
      drop("nobody", "gia");
      s.late = { state: "asking", at: t };
      s.later.push({ at: t + 15_000, do: "nobody" });
      return { state: s, alert: { to: "late", title: "Omar isn’t in yet", body: `${home}. I’m looking for cover.` } };
    case "requests":
      s.requests = [{ id: "swap", date: add(nextMonday(s), 3), answer: "" }, { id: "off", date: add(nextMonday(s), 12), answer: "" }];
      return { state: s, alert: { to: "requests", title: "Nora asked for 2 things", body: "A swap and a day off" } };
    case "delivery":
      s.delivery = { item: "Tofu", state: "short" };
      return { state: s, alert: { to: "delivery", title: "1 case of tofu is missing", body: `Nora checked the ${home} delivery.` } };
    case "week":
      drop("filled", "replies", "omar");
      s.week = { state: "ready", fill: "open", omar: "" };
      return { state: s, alert: { to: "week", title: "Next week is ready to check", body: `${outletCount(s)}, 1 shift still open` } };
  }
}

/** What arrives by itself. The same state back when nothing is due. `alerts`: what to tell them, oldest first. */
export function managerTick(was: ManagerState, now: number): { state: ManagerState; alerts: Alert[] } {
  if (!was.later.some((l) => l.at <= now)) return { state: was, alerts: [] };
  const s = structuredClone(was);
  const alerts: Alert[] = [];
  const home = homeOutlet(s);
  const due = s.later.filter((l) => l.at <= now).sort((a, b) => a.at - b.at);
  s.later = s.later.filter((l) => l.at > now);
  for (const l of due) {
    if (l.do === "filled" && s.week?.fill === "asking") {
      s.week.fill = "filled";
      alerts.push({ to: "week", title: "Finn said yes", body: `Friday’s open shift at ${home} is filled.` });
    }
    if (l.do === "replies" && s.week?.state === "invited") {
      s.week.state = "replies";
      alerts.push({ to: "replies", title: "Omar hasn’t answered", body: "Everyone else has said yes to next week." });
    }
    if (l.do === "omar" && s.week?.omar === "cover") {
      s.week.omar = "covered";
      alerts.push({ to: "replies", title: "Omar’s shifts are covered", body: "Tessa and Finn each took 2." });
    }
    if (l.do === "nobody" && s.late?.state === "asking") {
      s.late.state = "nobody";
      alerts.push({ to: "late", title: `Nobody at ${home} can cover`, body: "Shall I ask another outlet?" });
    }
    if (l.do === "gia" && s.late?.state === "away") {
      s.late.state = "covered";
      alerts.push({ to: "late", title: "Gia said yes", body: `They’re on the way to ${home}.` });
    }
  }
  return { state: s, alerts };
}

export function managerAct(was: ManagerState, a: ManagerAction, now: Date): ManagerState {
  const s = structuredClone(was);
  const t = now.getTime();
  const home = homeOutlet(s);
  const log = (text: string) => void s.log.unshift({ at: t, text });
  switch (a.do) {
    case "ask-fill":
      if (s.week?.fill !== "open") return was;
      s.week.fill = "asking";
      s.later.push({ at: t + 6_000, do: "filled" });
      return s;
    case "invite":
      if (s.week?.state !== "ready") return was;
      s.week.state = "invited";
      log(`Invited staff to ${nextWeek(s)}`);
      s.later.push({ at: t + 10_000, do: "replies" });
      return s;
    case "omar":
      if (s.week?.state !== "replies") return was;
      s.week = { ...s.week, state: "done", omar: a.how };
      if (a.how === "cover") s.later.push({ at: t + 8_000, do: "omar" });
      log(a.how === "cover" ? "Asked for cover for Omar’s 4 shifts" : "You’re calling Omar about next week");
      return s;
    case "late":
      if (!s.late || ["covered", "short", "mine"].includes(s.late.state)) return was;
      s.late.state = a.how;
      if (a.how === "away") s.later.push({ at: t + 7_000, do: "gia" });
      log(a.how === "away" ? "Asked Gia to cover for Omar" : a.how === "short" ? `${home} runs one short this morning` : "You’re sorting out cover for Omar");
      return s;
    case "answer": {
      const r = s.requests.find((x) => x.id === a.id);
      if (!r || r.answer) return was;
      r.answer = a.yes ? "yes" : "no";
      log(`${a.yes ? "Approved" : "Declined"} Nora’s ${r.id === "swap" ? "swap" : "day off"}`);
      return s;
    }
    case "delivery":
      if (s.delivery?.state !== "short") return was;
      s.delivery.state = a.send ? "sent" : "left";
      log(a.send ? `Told SJ Distributor about the missing ${s.delivery.item.toLowerCase()}` : `You’re sorting out the missing ${s.delivery.item.toLowerCase()}`);
      return s;
    case "order": {
      const cases = Object.fromEntries(Object.entries(a.cases).filter(([, n]) => n > 0));
      const n = Object.keys(cases).length;
      if (!n || s.orders[a.stock.id]) return was;
      s.orders[a.stock.id] = { at: t, cases };
      if (!s.seen.includes(stockKey(a.stock))) s.seen.push(stockKey(a.stock));
      log(`Approved the ${a.stock.outlet} order, ${n} ${n === 1 ? "item" : "items"}`);
      return s;
    }
    case "seen":
      if (s.seen.includes(stockKey(a.stock))) return was;
      s.seen.push(stockKey(a.stock));
      return s;
  }
}

// ───────── What's shown ─────────

export const outletCount = (s: ManagerState) => (s.outlets.length === 1 ? s.outlets[0] : `${s.outlets.length} outlets`);
export const isSample = (o: OutletStock) => o.id.startsWith("sample-");
/** Shared counts first; the sample one only when there are none. */
export const stocksFor = (s: ManagerState, real: OutletStock[]) => (real.length || !s.sample ? real : [s.sample]);

/** With the approved orders of real counts, which are saved with the stock. Only the sample's is kept on this phone. */
export function withOrders(s: ManagerState, stocks: OutletStock[]): ManagerState {
  const orders = Object.fromEntries(Object.entries(s.orders).filter(([id]) => id.startsWith("sample-")));
  for (const o of stocks) {
    const order = orderOf(o);
    if (order) orders[o.id] = { at: Date.parse(order.at), cases: Object.fromEntries(order.lines.map((l) => [l.key, l.cases])) };
  }
  return { ...s, orders };
}

export type Todo = { to: Place; title: string; detail: string; go: string; facts: [string, string][]; /** The outlet, for stock. */ outlet?: string };
/** What needs the manager, the most urgent first. */
export function todos(s: ManagerState, stocks: OutletStock[]): Todo[] {
  const out: Todo[] = [];
  const home = homeOutlet(s);
  if (s.late?.state === "nobody") out.push({ to: "late", title: `Nobody at ${home} can cover`, detail: "Omar isn’t in. I asked 3 people for 6:30 AM–2 PM", go: "See who else can", facts: [] });
  else if (s.late?.state === "asking") out.push({ to: "late", title: "Omar isn’t in yet", detail: `${home}, started at 6:30 AM`, go: "See what’s happening", facts: [["Late by", "20 min"], ["Cover", "Asking"]] });
  for (const o of stocks) {
    if (s.orders[o.id] || s.seen.includes(stockKey(o))) continue;
    const low = o.items.filter(isLowLine).length;
    const order = orderLines(o).filter((l) => l.cases).length;
    // Nothing to decide. It's in the list of outlets.
    if (!order) continue;
    out.push({ to: "stock", outlet: o.outlet, title: `${firstName(o.by)} counted ${o.outlet}`, detail: "Check what to order", go: "Check the order", facts: [["Counted", `${o.counted} of ${o.items.length}`], ["Low", String(low)], ["To order", String(order)]] });
  }
  if (s.delivery?.state === "short") out.push({ to: "delivery", title: `1 case of ${s.delivery.item.toLowerCase()} is missing`, detail: `Nora checked the ${home} delivery`, go: "See the delivery", facts: [] });
  const asks = s.requests.filter((r) => !r.answer).length;
  if (asks) out.push({ to: "requests", title: asks === 1 ? "1 request to answer" : `${asks} requests to answer`, detail: "From Nora Kim", go: "Answer", facts: [] });
  if (s.week?.state === "replies") out.push({ to: "replies", title: "Omar hasn’t answered", detail: `About next week, ${nextWeek(s)}`, go: "See the replies", facts: [["Said yes", "12 of 13"], ["No answer", "1"]] });
  if (s.week?.state === "ready") out.push({ to: "week", title: "Next week is ready", detail: `${nextWeek(s)}. Staff haven’t seen it yet`, go: "Check the week", facts: [["Shifts filled", String(s.outlets.length * SHIFTS - (s.week.fill === "filled" ? 0 : 1))], ["Still open", s.week.fill === "filled" ? "0" : "1"]] });
  return out;
}

/** Something made up has happened: shifts only show then to a manager who is signed in, as their real ones aren't connected. */
export const practising = (s: ManagerState) => !!(s.week || s.late || s.delivery || s.requests.length);

/** Who's in at each outlet this morning. */
export function outletsToday(s: ManagerState): { name: string; detail: string; value: string; late: boolean }[] {
  const late: Record<Late["state"], string> = { asking: "Omar is late, finding cover", nobody: "Omar is late, nobody can cover yet", away: "Omar is late, asking Gia", covered: "Gia is covering for Omar", short: "Running one short", mine: "You’re finding cover for Omar" };
  return s.outlets.map((name, i) => (i || !s.late ? { name, detail: "Everyone’s in", value: "4 of 4", late: false } : { name, detail: late[s.late.state], value: s.late.state === "covered" ? "4 of 4" : "3 of 4", late: s.late.state !== "covered" }));
}

/** Each outlet's last count. `today`: it was counted today. `low`: how many items. Outlets with a problem first, then the ones not counted. */
export type OutletRow = { name: string; stock: OutletStock | null; today: boolean; low: number };
export function outletRows(s: ManagerState, stocks: OutletStock[], now: Date): OutletRow[] {
  const names = [...new Set([...s.outlets, ...stocks.map((o) => o.outlet)])];
  return names
    .map((name) => {
      const stock = stocks.find((o) => o.outlet === name) ?? null;
      return { name, stock, today: !!stock && new Date(stock.at).toDateString() === now.toDateString(), low: stock?.items.filter(isLowLine).length ?? 0 };
    })
    .sort((a, b) => Number(b.low > 0) - Number(a.low > 0) || Number(a.today) - Number(b.today));
}
/** What's low at every outlet, the emptiest first. `ordered`: the manager has approved an order with it. */
export type LowRow = { outlet: string; line: StockLine; ordered: boolean };
export const lowRows = (s: ManagerState, stocks: OutletStock[]): LowRow[] =>
  stocks
    .flatMap((o) => o.items.filter(isLowLine).map((line) => ({ outlet: o.outlet, line, ordered: (s.orders[o.id]?.cases[line.key] ?? 0) > 0 })))
    .sort((a, b) => Number(a.ordered) - Number(b.ordered) || a.line.count! / a.line.low! - b.line.count! / b.line.low!);

/** Next week at each outlet. */
export const outletsNextWeek = (s: ManagerState) => s.outlets.map((name, i) => ({ name, open: !i && s.week?.fill !== "filled", detail: i || s.week?.fill === "filled" ? "All filled" : s.week?.fill === "asking" ? "Asking Finn about Friday" : "1 open on Friday", value: `${!i && s.week?.fill !== "filled" ? SHIFTS - 1 : SHIFTS} of ${SHIFTS}` }));
export const daysNextWeek = (s: ManagerState, outlet: string) =>
  Array.from({ length: 7 }, (_, i) => {
    const date = add(nextMonday(s), i);
    const open = i === 4 && outlet === homeOutlet(s) && s.week?.fill !== "filled";
    return { date, shifts: i > 4 ? 7 : 6, open, detail: open ? "Barista missing, 2–7 PM" : "All filled" };
  });
export const requestText = (r: Request) => (r.id === "swap" ? { title: "Swap a shift", line: "6:30 AM–2 PM", detail: "Dean Ito takes it from Nora" } : { title: "Day off", line: `${weekday(r.date)}, all day`, detail: "That week isn’t planned yet" });
export { dayOfMonth };

// ───────── The order ─────────

/** `each`: how many units one of them holds: a case, or 1 for what comes singly. `use`: units a day. `days`: from the count until the delivery, on `on`. */
export type OrderLine = { line: StockLine; each: number; supplier: string; cases: number; use: number; days: number; on: string };
const known = (l: StockLine) => COUNT_ITEMS.find((i) => i.key === l.key) ?? matchName(l.name, COUNT_ITEMS, (i) => i.name);
/** What's used until the delivery comes, plus the buffer (the minimum), less what's here and on its way. In full cases. */
export function suggest(l: StockLine, each: number, use = 0, days = 0): number {
  if (l.count == null || (l.low == null && !use)) return 0;
  const need = use * days + (l.low ?? 0) - l.count - (l.coming ?? 0);
  return need > 1e-9 ? Math.ceil(need / each - 1e-9) : 0;
}
/** When it isn't known (a sample count): KoreFi's usual wait. */
function usualWait(o: OutletStock) {
  const d = new Date(o.at);
  return { on: arrivesOn(DEFAULT_DELIVERY, isoDay(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))), days: DEFAULT_DELIVERY.notice };
}
export const orderLines = (o: OutletStock): OrderLine[] =>
  o.items.flatMap((line) => {
    const i = known(line);
    if (!i || line.count == null) return [];
    const use = i.use ?? 0;
    const wait = o.arrives?.[i.supplier] ?? usualWait(o);
    return [{ line, each: i.pack, supplier: i.supplier, cases: suggest(line, i.pack, use, wait.days), use, ...wait }];
  });
/** "2 cases", or "3 bags" for what comes singly. */
export const casesText = (l: Pick<OrderLine, "line" | "each">, n: number) => (l.each > 1 ? `${n} ${n === 1 ? "case" : "cases"}` : `${n} ${n === 1 ? l.line.unit : l.line.units}`);
/** There's something to order from this count. Not the same as low: enough today can be too little by the delivery. */
export const needsOrder = (o: OutletStock) => orderLines(o).some((l) => l.cases);
/** About how much there'll be once it comes: what's left by then, and the order. */
export const after = (l: Pick<OrderLine, "line" | "each" | "use" | "days">, n: number) => Math.round((Math.max(0, l.line.count! + (l.line.coming ?? 0) - l.use * l.days) + n * l.each) * 10) / 10;
/** Why it's on the order: "Uses about 9 a day, arrives Wed, Dec 30. 24 on the way". */
export const whyText = (l: OrderLine) =>
  `${l.use ? `Uses about ${fmtNum(l.use)} a day, arrives` : "Arrives"} ${dayText(l.on)}${l.line.coming ? `. ${fmtNum(l.line.coming)} already on the way` : ""}${l.use && l.line.count! + (l.line.coming ?? 0) < l.use * l.days ? ". May run out before then" : ""}`;

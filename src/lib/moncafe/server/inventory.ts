// The Inventory agent (Agents → Inventory agent), one function per node of its flow (lib/moncafe/pieces, template
// "auto-ordering"). Same node structure as the HolyShred Kitchen Stock Agent, fitted to Mon' Cafe:
//   read shifts → read stock items & suppliers → read what each menu item uses → read sales & big orders →
//   find who's on shift → ask for the count → wait for the count (each reply: voice to text, read the counts, check
//   units and odd numbers, ask only for what's missing) → tell the manager who didn't finish → order maths →
//   supplier recap & emails → the manager approves (Looks good / What if / Ready to confirm) → email the suppliers →
//   dashboard → delivery check (the Auto ordering nodes) → the day's summary.
//
// Demand is last 4 weeks of sales for the same weekday (data.dayFor split over the menu, as the sales sheets are),
// turned into stock with My restaurant → What each menu item uses. Runs against the Schedule agent's store (server/invites),
// like the other ordering nodes. Server only.

import { MENU } from "../menu";
import { amountText, bigOrdersOf, DAY_SHORT, fmtNum, keyOf, matchName, stockItemsOf, supplierOf, suppliersOf, unitName, usageOf, type BigOrder, type Packs, type StockItem, type SupplierRule, type Usage } from "../inventory";
import { ALIASES, inCountUnits, UNIT_RE, type Said } from "../spoken";
import { DAY, isoDay } from "../time";
import { list, mine, tag, type Ctx, type Job, type Store } from "./cover";
import { dayFor } from "./data";
import { restaurantName } from "./org";
import { emailConfigured, orderInbox, sendEmail } from "./email";
import type { Gate, OrderLine, StepResult, StockCheck } from "./ordering";
import { localDay } from "./phrases";
import { dayText, mondayOf } from "./schedule";
import { sheetWriterConfigured, writeSheetTabs, type SheetCell, type TabWrite } from "./sheets";
import { escapeHtml, type Button } from "./telegram";

/** Days the forecast looks ahead: long enough for a supplier who takes orders twice a week plus its lead time. */
const HORIZON = 14;
/** How long a demo bot takes to answer. */
const REPLY_IN = 6_000;

// ───────── Types ─────────

export type PlanLine = {
  key: string;
  name: string;
  count: number | null;
  keep: number;
  supplier: string;
  status: "order" | "late" | "low" | "enough" | "uncounted" | "later";
  cases: number;
  /** Count units the cases hold. */
  units: number;
  cost: number;
  why: string;
  /** Count units to buy locally, when it runs out before a delivery can come. */
  buyLocal: number;
  arrives: number;
  capped: boolean;
};
export type SupplierOrder = { name: string; arrives: number; arrivesText: string; orderBy: string; total: number; lines: { key: string; name: string; cases: number; text: string }[] };
export type Plan = { label: string; lines: PlanLine[]; suppliers: SupplierOrder[]; total: number; sold: number; bigQty: number };

/** One outlet's count on one day, from the ask to the manager's decision. */
export type StockCount = {
  id: string;
  outlet: string;
  date: string;
  person: string;
  /** The outlet manager's chat. */
  chat: string;
  state: "asked" | "counted" | "late" | "approve" | "approved" | "skipped";
  note?: string;
  items: StockItem[];
  counts: Record<string, number>;
  /** The numbers of the last finished count, to notice a big change. */
  prev?: Record<string, number>;
  /** Odd numbers waiting to be confirmed or corrected. */
  pending: Record<string, number>;
  /** Items the kitchen doesn't have or use today: not zero, and not missing. */
  na?: Record<string, true>;
  /** What the person counting wants the manager to know: "Need coconut milk". */
  notes?: string[];
  heard: number;
  voice: number;
  odd: number;
  fixed: number;
  plan?: Plan;
  whatIf?: Plan;
  /** The unconfirmed big order the what-if adds, in words ("Fri's office breakfast for Northwind"), and what's in it. */
  bigWhat?: string;
  bigItems?: string;
  choice?: "current" | "whatif";
  email?: boolean;
  messageId?: number;
  text?: string;
  /** The demo bot's scripted reply stage. */
  step?: number;
  /** The Delivery check's records (ordering StockCheck ids), once ordered. */
  orders?: string[];
  /** Counted by talking to KoreFi (server/countCall). */
  call?: CountCall;
};
/** `asking`: the item just asked about. `confirm`: the item whose odd number needs a yes. `checking`: everything is counted, and they were asked if it's right.
 *  `listing`: they're saying the whole list and KoreFi only listens. `live`: they say the list, so nothing is asked item by item. `chat`: by message, not on a call. `rest`: what's left has been named once. `loose`: a number still without its item.
 *  `said`: the words each number came from. `was`: the number it replaced. Both by item key. */
export type CountCall = { startedAt: number; lastAt: number; endedAt?: number; asking?: string; confirm?: string; skipped: string[]; checking?: boolean; listing?: boolean; live?: boolean; chat?: boolean; rest?: boolean; /** The last number written down. */ last?: string; loose?: { qty: number; unit: string; loose?: number; how?: "add" | "set"; place?: string }; said?: Record<string, string>; was?: Record<string, number>; /** What was counted in each place, for an item kept in more than one. */ places?: Record<string, Record<string, number>>; /** They said a second number for something already counted: add it, or change to it? */ again?: { key: string; qty: number; place?: string; /** KoreFi said this number aloud: a yes changes to it. */ yes?: boolean }; /** How many, of something that comes in more than one pack size: they still have to say which. */ size?: { key: string; qty: number; how?: "add" | "set"; place?: string }; /** Which packs a count was made of. Only true while they add up to it. */ packs?: Record<string, Packs>; /** What an amount they asked about comes to: a yes writes it down. */ offer?: { key: string; qty: number }; /** They said a zone is empty: a yes puts zero for these items. */ empty?: string[]; /** They just asked something, so a number KoreFi says is an answer. */ asked?: boolean; /** The last thing said, if it ended on a number, and the count before it: a pause can cut "300 … grams" in two. */ cut?: { text: string; at: number; before: string }; /** The place they said they're in. */ here?: string; /** The count before each of the last few changes, to take one back. */ undo?: { counts: Record<string, number>; pending: Record<string, number>; places: Record<string, Record<string, number>>; na: Record<string, true>; notes: string[]; last?: string }[]; lang?: "en" | "es" | "th" };

export type CountJob = "count-reply";
export const isCountJob = (j: Job) => j.do === "count-reply";

const done = (output: unknown): StepResult => ({ done: true, output });
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const countsOf = (store: Store, v: unknown) => {
  const want = new Set(ids(v));
  return (store.inventory ?? []).filter((c) => want.has(c.id));
};
const minutes = (v: unknown, d: number) => Math.max(0, Number(v ?? d) || 0) * 60_000;
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const addDays = (iso: string, n: number) => isoDay(Date.parse(`${iso}T00:00:00Z`) + n * DAY);
const dowOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
/** "today", "tomorrow", "Mon". */
const dayWord = (date: string, d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : DAY_SHORT[dowOf(addDays(date, d))]);
const timeWord = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}${min % 60 ? `:${String(min % 60).padStart(2, "0")}` : ""} ${min < 720 ? "AM" : "PM"}`;
/** "3 cases", or for items bought one at a time "2 bags". */
const casesWord = (it: StockItem, n: number) => (it.pack > 1 ? (n === 1 ? "1 case" : `${n} cases`) : amountText(it, n));

// ───────── Sales → stock ─────────

const WEIGHT = MENU.reduce((s, i) => s + i.pop * i.price, 0);
const DELIVERY_APPS = ["DoorDash", "Uber Eats", "Grubhub"];
/** Menu items sold at an outlet on a day: its sales (data.dayFor, every channel) split by how popular and pricey each is. */
function soldOn(date: string, outlet: string): number[] {
  const gross = dayFor(date, outlet).reduce((s, c) => s + c.gross, 0);
  return MENU.map((i) => (gross * i.pop) / WEIGHT);
}
/** The share of a day's sales that came through the delivery apps (the rest is in store and website: the POS). */
function appShareOn(date: string, outlet: string): number {
  const day = dayFor(date, outlet);
  const gross = day.reduce((s, c) => s + c.gross, 0);
  return gross ? day.filter((c) => DELIVERY_APPS.includes(c.channel)).reduce((s, c) => s + c.gross, 0) / gross : 0;
}

/** One outlet's next HORIZON days: menu items expected (same weekday, last 4 weeks) and the stock they use. */
export type OutletDemand = { outlet: string; sold: number[]; /** Of `sold`, through the delivery apps. */ apps: number[]; use: Record<string, number[]>; extra: Record<string, number[]>; bigQty: number[]; extraQty: number[]; big: BigOrder[] };

export function demandFor(outlet: string, today: string, items: StockItem[], usage: Usage[], big: BigOrder[]): OutletDemand {
  const usageOfMenu = new Map(usage.map((u) => [keyOf(u.menu), u.uses]));
  const zero = () => Array.from({ length: HORIZON }, () => 0);
  const use = Object.fromEntries(items.map((i) => [i.key, zero()]));
  const extra = Object.fromEntries(items.map((i) => [i.key, zero()]));
  const sold = zero();
  const apps = zero();
  const bigQty = zero();
  const extraQty = zero();
  const mineBig = big.filter((b) => !b.outlet || b.outlet === outlet);
  for (let d = 0; d < HORIZON; d++) {
    const date = addDays(today, d);
    const avg = MENU.map(() => 0);
    for (let w = 1; w <= 4; w++) {
      const past = addDays(date, -7 * w);
      const share = appShareOn(past, outlet);
      soldOn(past, outlet).forEach((q, k) => {
        avg[k] += q / 4;
        apps[d] += (q * share) / 4;
      });
    }
    avg.forEach((q, k) => {
      sold[d] += q;
      for (const u of usageOfMenu.get(keyOf(MENU[k].name)) ?? []) use[u.item][d] += q * u.amount;
    });
    // Big orders this week only (the day's next occurrence).
    for (const b of mineBig.filter((x) => x.day === dowOf(date) && d < 7)) {
      for (const w of b.what) {
        const to = b.confirmed ? use : extra;
        if (b.confirmed) bigQty[d] += w.qty;
        else extraQty[d] += w.qty;
        for (const u of usageOfMenu.get(keyOf(w.menu)) ?? []) to[u.item][d] += w.qty * u.amount;
      }
    }
  }
  return { outlet, sold, apps, use, extra, bigQty, extraQty, big: mineBig };
}

// ───────── Order maths ─────────

/** When a supplier's order placed on its next order day arrives, and when the one after it would (days from today). */
function timing(rule: SupplierRule, todayDow: number) {
  const can = (d: number) => !rule.orderDays || rule.orderDays.includes((todayDow + d) % 7);
  let orderIn = 0;
  while (!can(orderIn) && orderIn < 7) orderIn++;
  let next = orderIn + 1;
  while (!can(next) && next < orderIn + 8) next++;
  return { orderIn, arrive: orderIn + rule.lead, nextArrive: next + rule.lead };
}

/**
 * Per item: what's used until the order can arrive (today's included: the count is taken in the morning), then what
 * the order has to cover until the delivery after it, plus the keep level, minus what's left, in whole cases, capped
 * by shelf space but never below what's needed. Too late: it runs out before a delivery can come, so buy locally.
 */
export function planFor(date: string, items: StockItem[], rules: SupplierRule[], demand: OutletDemand, counts: Record<string, number>, whatIf: boolean): Plan {
  const today = dowOf(date);
  const lines: PlanLine[] = items.map((it) => {
    const rule = supplierOf(rules, it.supplier);
    const t = timing(rule, today);
    const u = (d: number) => (demand.use[it.key]?.[d] ?? 0) + (whatIf ? (demand.extra[it.key]?.[d] ?? 0) : 0);
    const base: PlanLine = { key: it.key, name: it.name, count: counts[it.key] ?? null, keep: it.keep, supplier: rule.name, status: "uncounted", cases: 0, units: 0, cost: 0, why: "not counted", buyLocal: 0, arrives: t.arrive, capped: false };
    const c = counts[it.key];
    if (c == null) return base;
    let left = c;
    let runsOut: number | null = null;
    for (let d = 0; d < t.arrive; d++) {
      left -= u(d);
      if (left < 0 && runsOut == null) runsOut = d;
    }
    const atArrive = Math.max(0, left);
    const short = left < 0 ? Math.ceil(-left) : 0;
    let window = 0;
    for (let d = t.arrive; d < Math.min(t.nextArrive, HORIZON); d++) window += u(d);
    const want = window + it.keep - atArrive;
    let cases = want > 0 ? Math.ceil(want / it.pack - 1e-9) : 0;
    let capped = false;
    if (it.shelf != null) {
      const most = Math.floor((it.shelf - atArrive) / it.pack);
      const least = Math.max(0, Math.ceil((window - atArrive) / it.pack - 1e-9));
      if (cases > most) {
        cases = Math.max(least, most);
        capped = true;
      }
    }
    const delivery = rule.lead > 1 ? `, ${rule.lead}-day delivery` : "";
    /** The first day what's left falls under `floor` (0: runs out), or null. */
    const firstUnder = (floor: number) => {
      let l = c;
      for (let d = 0; d < Math.min(t.nextArrive, HORIZON); d++) if ((l -= u(d)) < floor) return d;
      return null;
    };
    if (t.orderIn > 0) {
      // Not an order day: nothing goes out today; say when it can, and if it runs out first.
      const next = `next order ${dayWord(date, t.orderIn)}, arrives ${dayWord(date, t.arrive)}`;
      if (short) return { ...base, status: "late", buyLocal: short, why: `runs out ${dayWord(date, runsOut!)}, ${next}` };
      if (cases > 0) return { ...base, status: "later", why: next };
      return { ...base, status: c - u(0) < it.keep ? "low" : "enough", why: c - u(0) < it.keep ? `below ${fmtNum(it.keep)} after today` : "enough" };
    }
    const units = cases * it.pack;
    const cost = cases * (it.price ?? 0);
    if (short) return { ...base, status: "late", cases, units, cost, buyLocal: short, capped, why: `runs out ${dayWord(date, runsOut!)}, before the delivery ${dayWord(date, t.arrive)}` };
    if (cases > 0) {
      const out = firstUnder(0);
      const under = firstUnder(it.keep) ?? t.nextArrive - 1;
      const why = `${out != null ? `runs out ${dayWord(date, out)}` : `under ${fmtNum(it.keep)} ${under === 0 ? "today" : `by ${dayWord(date, under)}`}`}${delivery}`;
      return { ...base, status: "order", cases, units, cost, capped, why: capped ? `${why}, capped by shelf space` : why };
    }
    return { ...base, status: c - u(0) < it.keep ? "low" : "enough", why: c - u(0) < it.keep ? `below ${fmtNum(it.keep)} after today` : "enough" };
  });
  const bySupplier = new Map<string, SupplierOrder>();
  for (const l of lines.filter((x) => x.cases > 0)) {
    const it = items.find((i) => i.key === l.key)!;
    const rule = supplierOf(rules, l.supplier);
    const s = bySupplier.get(l.supplier) ?? { name: l.supplier, arrives: l.arrives, arrivesText: dayWord(date, l.arrives), orderBy: rule.cutoff != null ? timeWord(rule.cutoff) : "", total: 0, lines: [] };
    s.total += l.cost;
    s.lines.push({ key: l.key, name: l.name, cases: l.cases, text: `${l.name} ${casesWord(it, l.cases)}` });
    bySupplier.set(l.supplier, s);
  }
  const suppliers = [...bySupplier.values()];
  const week = (a: number[]) => a.slice(0, 7).reduce((s, x) => s + x, 0);
  return { label: whatIf ? "With the big order" : "Current plan", lines, suppliers, total: suppliers.reduce((s, x) => s + x.total, 0), sold: Math.round(week(demand.sold)), bigQty: week(whatIf ? demand.bigQty.map((q, i) => q + demand.extraQty[i]) : demand.bigQty) };
}

// ───────── Messages ─────────

const BULLET: Record<PlanLine["status"], string> = { order: "🔴 <b>Order today</b>", late: "⚠️ <b>Too late to order</b>", later: "📅 <b>Ordered on another day</b>", low: "🟡 <b>Low after today</b>", uncounted: "⏸ <b>Not counted</b>", enough: "" };

function lineText(c: StockCount, l: PlanLine) {
  const it = c.items.find((i) => i.key === l.key)!;
  const n = escapeHtml(l.name);
  if (l.status === "late") return `• ${n} – ${escapeHtml(l.why)}. Buy ${escapeHtml(amountText(it, l.buyLocal))} locally.${l.cases ? ` ${escapeHtml(casesWord(it, l.cases))} arrive ${escapeHtml(dayWord(c.date, l.arrives))}.` : ""}`;
  if (l.status === "order") return `• ${n} – ${escapeHtml(casesWord(it, l.cases))} (${escapeHtml(l.why)})`;
  return `• ${n}${l.status === "uncounted" ? "" : ` – ${escapeHtml(l.why)}`}`;
}

/** The order check, as the manager reads it. `diff`: the what-if's changes from the current plan. */
function planText(c: StockCount, p: Plan, diff?: Plan) {
  const head = `📦 <b>Order check · ${escapeHtml(c.outlet)} · ${dayText(c.date)}</b>`;
  const sold = `Next 7 days: ${p.sold.toLocaleString("en-US")} drinks and food forecast (same days, last 4 weeks)${p.bigQty ? ` + ${p.bigQty} in big orders` : ""}`;
  const pending = !diff && c.bigWhat ? `\n⏳ ${escapeHtml(c.bigWhat)} (${escapeHtml(c.bigItems ?? "")}) isn't confirmed yet, so it's not in this order` : "";
  let changes = "";
  if (diff) {
    const moved = p.lines.filter((l) => {
      const was = diff.lines.find((x) => x.key === l.key);
      return was && (was.cases !== l.cases || was.status !== l.status);
    });
    const rows = moved.map((l) => {
      const it = c.items.find((i) => i.key === l.key)!;
      const was = diff.lines.find((x) => x.key === l.key)!;
      return `• ${escapeHtml(l.name)} – ${was.cases} → ${escapeHtml(casesWord(it, l.cases))}${l.cost !== was.cost ? ` (${l.cost > was.cost ? "+" : "−"}${usd(Math.abs(l.cost - was.cost))})` : ""}`;
    });
    changes = `\n\n🔼 <b>What changes</b>\n${rows.length ? rows.join("\n") : "Nothing: what's on hand covers it."}${rows.length ? "\nEverything else stays the same." : ""}`;
  }
  const blocks = (["order", "late", "later", "low", "uncounted"] as const).flatMap((s) => {
    const ls = p.lines.filter((l) => l.status === s);
    return ls.length ? [`${BULLET[s]}\n${ls.map((l) => lineText(c, l)).join("\n")}`] : [];
  });
  const total = `💵 ${usd(p.total)} · ${plural(p.suppliers.length, "supplier")}`;
  return `${head}\n${sold}${pending}${changes}\n\n${blocks.join("\n\n") || "✅ Everything is above its keep level. Nothing to order."}\n\n${total}`;
}

function recapText(c: StockCount, p: Plan) {
  const blocks = p.suppliers.map((s) => `🚚 <b>${escapeHtml(s.name)}</b> · arrives ${escapeHtml(s.arrivesText)} · ${usd(s.total)}${s.orderBy ? ` · order by ${s.orderBy}` : ""}\n   ${escapeHtml(s.lines.map((l) => l.text).join(" · "))}`);
  return `👍 <b>Ready to confirm · ${escapeHtml(p.label)}</b>\n${escapeHtml(c.outlet)}\n\n${blocks.join("\n\n") || "Nothing to order."}\n\n💵 Total ${usd(p.total)} · ${plural(p.suppliers.length, "supplier")}`;
}

const btn = (c: StockCount, text: string, choice: string): Button => ({ text, data: `inv:${c.id}:${choice}` });

/** Sends a message to the outlet's manager and strips the buttons off the last one, so only the newest can be tapped. */
async function say(c: StockCount, ctx: Ctx, html: string, buttons?: Button[][]) {
  if (c.messageId && c.text) await ctx.io.editManager(c.chat, c.messageId, c.text);
  c.text = html;
  c.messageId = await ctx.io.manager(c.chat, html, buttons);
}

// ───────── The nodes ─────────

/** KoreFi → Get Stock Items: My restaurant → Stock items and Suppliers. */
function getStockItems(ctx: Ctx) {
  const items = stockItemsOf(ctx.knowledge);
  if (!items.length) throw new Error("There are no stock items. Add them in My restaurant → Stock items, one a line, like “Whole milk: gallon, case of 4, keep 10, shelf 32, Milk and dairy, $18 a case”.");
  const suppliers = suppliersOf(ctx.knowledge);
  const missing = [...new Set(items.map((i) => i.supplier).filter((s) => !suppliers.some((r) => keyOf(r.name) === keyOf(s))))];
  return {
    items,
    suppliers: [...suppliers, ...missing.map((name) => supplierOf([], name))],
    names: items.map((i) => i.name),
    fmt: {
      counts: `${items.length} items · ${new Set(items.map((i) => i.supplier)).size} suppliers`,
      lines: [
        ...items.map((i) => `${i.name}: counted in ${unitName(i, 1) || "each"}, ${i.pack > 1 ? `case of ${i.pack}` : "single"}, keep ${fmtNum(i.keep)}${i.shelf ? `, shelf ${i.shelf}` : ""}, ${i.supplier}${i.price ? `, ${usd(i.price)}` : ""}`),
        ...suppliers.map((s) => `${s.name}: ${s.lead}-day delivery${s.orderDays ? `, orders ${s.orderDays.map((d) => DAY_SHORT[d]).join(" & ")}` : ""}${s.cutoff != null ? `, by ${timeWord(s.cutoff)}` : ""}`),
        ...(missing.length ? [`No line in My restaurant → Suppliers for ${list(missing)}: next-day delivery assumed`] : []),
      ].join("\n"),
    },
  };
}

/** KoreFi → Get Menu Usage: My restaurant → What each menu item uses, in each stock item's count unit. */
function getUsage(input: Record<string, unknown>, ctx: Ctx) {
  const items = (Array.isArray(input.items) ? input.items : []) as StockItem[];
  if (!items.length) throw new Error("This step needs Get Stock Items' items.");
  const { usage, problems } = usageOf(ctx.knowledge, items);
  if (!usage.length) throw new Error("My restaurant → What each menu item uses is empty. Add lines like “Latte: whole milk 9 oz, espresso beans 18 g”.");
  const used = new Set(usage.map((u) => keyOf(u.menu)));
  const none = MENU.filter((m) => !used.has(keyOf(m.name))).map((m) => m.name);
  return {
    usage,
    problems,
    fmt: {
      counts: `${usage.length} menu items use stock · ${none.length} use none of it`,
      lines: [...usage.map((u) => `${u.menu}: ${u.uses.map((x) => `${items.find((i) => i.key === x.item)?.name} ${fmtNum(Math.round(x.amount * 1000) / 1000)}`).join(", ")}`), ...problems.map((p) => `⚠️ ${p}`)].join("\n"),
    },
  };
}

/** KoreFi → Get Sales Forecast: each outlet's next days from the same weekdays of the last 4 weeks, plus big orders. */
function getDemand(input: Record<string, unknown>, ctx: Ctx) {
  const items = (Array.isArray(input.items) ? input.items : []) as StockItem[];
  const usage = (Array.isArray(input.usage) ? input.usage : []) as Usage[];
  if (!items.length || !usage.length) throw new Error("This step needs Get Stock Items' items and Get Menu Usage's usage.");
  const today = localDay(ctx.now);
  const outlets = ctx.knowledge.outlets.map((o) => o.name).filter((o) => mine(ctx, o));
  const big = bigOrdersOf(ctx.knowledge, MENU.map((m) => m.name), outlets);
  const demand = Object.fromEntries(outlets.map((o) => [o, demandFor(o, today, items, usage, big)]));
  const week = (o: string) => Math.round(demand[o].sold.slice(0, 7).reduce((s, x) => s + x, 0));
  return {
    date: today,
    demand,
    big,
    fmt: {
      counts: `${outlets.length} outlets · next 7 days from the last 4 weeks · ${plural(big.length, "big order")}`,
      lines: [...outlets.map((o) => `${o}: ${week(o).toLocaleString("en-US")} drinks and food`), ...big.map((b) => `${DAY_SHORT[b.day]}${b.outlet ? `, ${b.outlet}` : ""}: ${b.what.map((w) => `${w.qty} ${w.menu}`).join(", ")} (${b.confirmed ? "confirmed" : "not confirmed"})`)].join("\n"),
    },
  };
}

function countAsk(store: Store, c: StockCount) {
  const names = c.items.map((i) => `${i.name}${unitName(i) ? ` (${unitName(i)})` : ""}`).join(" · ");
  const ex = c.items
    .slice(0, 2)
    .map((i) => `${i.name.toLowerCase()} ${Math.max(1, Math.round(i.keep * 0.6))}`)
    .join(", ");
  return `☀️ <b>Count time · ${escapeHtml(c.outlet)}</b>\n${tag(store, c.person)}, send the stock count by voice or text.\n\n${escapeHtml(names)}\n\nExample: “${escapeHtml(ex)}”.`;
}

/** Telegram → Ask for the Count: one person on shift at each outlet, in the staff chat (and their bot's private chat). */
async function askCount(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const people = (Array.isArray(input.on_shift) ? input.on_shift : []) as { outlet: string; person: string }[];
  const items = (Array.isArray(input.items) ? input.items : []) as StockItem[];
  const date = localDay(ctx.now);
  store.inventory = (store.inventory ?? []).filter((c) => c.date >= addDays(date, -14));
  const created: StockCount[] = [];
  for (const { outlet, person } of people) {
    for (const old of store.inventory.filter((c) => c.outlet === outlet && c.date === date && ["asked", "counted", "late", "approve"].includes(c.state))) Object.assign(old, { state: "skipped", note: "replaced by a newer run" });
    const c: StockCount = { id: String(store.nextId++), outlet, date, person, chat: ctx.chatFor(outlet), state: "asked", items, counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0 };
    store.inventory.push(c);
    created.push(c);
    const html = countAsk(store, c);
    await ctx.io.group(html);
    // The presenter plays the bot in its private chat: the count can be said there too, by voice.
    const dm = ctx.io.dm ? await ctx.io.dm(person, html).catch(() => null) : null;
    const script = ctx.bots.get(person);
    // A bot nobody plays answers by itself (Omar never does); one the presenter plays waits for them.
    if (script && script !== "omar" && dm == null) store.queue.push({ at: ctx.now.getTime() + REPLY_IN * created.length, do: "count-reply", person, week: mondayOf(date), problem: c.id, step: 1 });
  }
  return { counts: created.map((c) => c.id), asked: created.map((c) => ({ outlet: c.outlet, person: c.person })), fmt: { counts: `Asked ${plural(created.length, "person", "people")} to count`, lines: created.map((c) => `${c.outlet}: ${c.person}`).join("\n") } };
}

/** Wait → Wait for the Count: done once every outlet has counted everything, or when the time runs out. */
function waitForCount(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): StepResult {
  const counts = countsOf(store, input.counts);
  const pending = counts.filter((c) => c.state === "asked");
  const until = gate.since + minutes(input.minutes, 15);
  if (pending.length && ctx.now.getTime() < until) {
    return { done: false, output: { waitingFor: pending.map((c) => c.person), until: new Date(until).toISOString(), fmt: { counts: pending.map((c) => `${c.outlet}: ${Object.keys(c.counts).length} of ${c.items.length} counted`).join(" · ") } } };
  }
  for (const c of pending) c.state = "late";
  const of = (f: (c: StockCount) => boolean) => counts.filter(f).map((c) => c.id);
  const sum = (f: (c: StockCount) => number) => counts.reduce((s, c) => s + f(c), 0);
  return done({
    counts: ids(input.counts),
    counted: of((c) => c.state === "counted"),
    late: of((c) => c.state === "late"),
    fmt: {
      counts: `${of((c) => c.state === "counted").length} counted · ${of((c) => c.state === "late").length} not finished`,
      lines: [...counts.map((c) => `${c.outlet}: ${Object.keys(c.counts).length} of ${c.items.length} counted by ${c.person}`), `${plural(sum((c) => c.heard), "message")} read (${sum((c) => c.voice)} by voice) · ${plural(sum((c) => c.odd), "odd number")} caught · ${plural(sum((c) => c.fixed), "correction")}`].join("\n"),
    },
  });
}

/** Telegram → Tell the Manager Who Didn't Finish: only when someone ran out of time. */
async function tellNoCount(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const late = countsOf(store, input.counts).filter((c) => c.state === "late");
  for (const c of late) {
    const missing = c.items.filter((i) => !(i.key in c.counts)).map((i) => i.name);
    const some = Object.keys(c.counts).length;
    await ctx.io.manager(c.chat, `🧺 <b>${escapeHtml(c.person.split(" ")[0])} didn't finish the stock count</b>\n${escapeHtml(c.outlet)} · ${some} of ${c.items.length} counted\nNot counted: ${escapeHtml(list(missing))}\n\n${some ? "The order check below leaves those out." : "Nothing was counted, so there's no order check for this outlet today."}`);
    if (!some) Object.assign(c, { state: "skipped", note: "nothing counted" });
  }
  return { counts: ids(input.counts), told: late.length, text: late.length ? `Told the manager about ${list(late.map((c) => c.outlet))}` : "Not needed: every count was finished" };
}

/** KoreFi → Calculate the Order: the current plan and, when a big order isn't confirmed yet, the what-if. */
function orderMaths(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const read = { items: (input.items ?? []) as StockItem[], suppliers: (input.suppliers ?? []) as SupplierRule[] };
  const demand = (input.demand ?? {}) as Record<string, OutletDemand>;
  const counts = countsOf(store, input.counts).filter((c) => c.state === "counted" || c.state === "late");
  for (const c of counts) {
    const d = demand[c.outlet];
    if (!d) throw new Error(`There's no sales forecast for ${c.outlet}.`);
    c.plan = planFor(c.date, read.items, read.suppliers, d, c.counts, false);
    const unconfirmed = d.big.filter((b) => !b.confirmed);
    c.whatIf = unconfirmed.length && d.extraQty.some((q) => q > 0) ? planFor(c.date, read.items, read.suppliers, d, c.counts, true) : undefined;
    c.bigWhat = c.whatIf ? unconfirmed.map((b) => `${DAY_SHORT[b.day]}'s ${b.about.charAt(0).toLowerCase()}${b.about.slice(1)}`).join(" and ") : undefined;
    c.bigItems = c.whatIf ? unconfirmed.flatMap((b) => b.what.map((w) => `${w.qty} ${w.menu.toLowerCase()}${w.qty > 1 && !w.menu.endsWith("s") ? "s" : ""}`)).join(", ") : undefined;
  }
  return {
    plans: counts.map((c) => c.id),
    fmt: {
      counts: `${plural(counts.length, "order")} worked out · ${usd(counts.reduce((s, c) => s + (c.plan?.total ?? 0), 0))}`,
      lines: counts
        .map((c) => {
          const p = c.plan!;
          const by = (s: PlanLine["status"]) => p.lines.filter((l) => l.status === s).map((l) => l.name);
          return `${c.outlet}: ${usd(p.total)} · order ${list(by("order")) || "nothing"}${by("late").length ? ` · too late: ${list(by("late"))}` : ""}${c.whatIf ? ` · with the big order: ${usd(c.whatIf.total)}` : ""}`;
        })
        .join("\n"),
    },
  };
}

/** KoreFi → Build the Supplier Recap: each supplier's lines and the email it gets, for the current plan. */
function supplierRecap(input: Record<string, unknown>, store: Store) {
  const counts = countsOf(store, input.plans);
  const rows = counts.flatMap((c) => (c.plan?.suppliers ?? []).map((s) => ({ outlet: c.outlet, ...s })));
  return {
    plans: ids(input.plans),
    suppliers: rows.map((r) => ({ outlet: r.outlet, supplier: r.name, arrives: r.arrivesText, orderBy: r.orderBy, total: r.total, lines: r.lines.map((l) => l.text).join(", ") })),
    fmt: { counts: `${plural(rows.length, "supplier order")}`, lines: rows.map((r) => `${r.outlet} → ${r.name}: ${r.lines.map((l) => l.text).join(", ")} · ${usd(r.total)} · arrives ${r.arrivesText}`).join("\n") },
  };
}

/** Telegram → Ask the Manager to Approve: the order check with Looks good / What if / Skip, then Ready to confirm. Waits. */
async function approveOrder(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): Promise<StepResult> {
  const counts = countsOf(store, input.plans);
  if (gate.first) {
    for (const c of counts.filter((x) => x.plan && (x.state === "counted" || x.state === "late"))) {
      c.state = "approve";
      const d = bigDay(c);
      const buttons: Button[][] = [[btn(c, "👍 Looks good", "ok")], ...(c.whatIf ? [[btn(c, `🤔 What if ${d >= 0 ? `${DAY_SHORT[d]}'s` : "the"} big order is confirmed?`, "wi")]] : []), [btn(c, "Skip today", "skip")]];
      await say(c, ctx, planText(c, c.plan!), buttons);
    }
  }
  const pending = counts.filter((c) => c.state === "approve");
  const until = gate.since + minutes(input.minutes, 240);
  if (pending.length && ctx.now.getTime() < until) return { done: false, output: { waitingFor: pending.map((c) => c.outlet), until: new Date(until).toISOString(), fmt: { counts: `Waiting for the manager: ${list(pending.map((c) => c.outlet))}` } } };
  for (const c of pending) {
    Object.assign(c, { state: "skipped", note: "not approved in time" });
    if (c.messageId && c.text) await ctx.io.editManager(c.chat, c.messageId, `${c.text}\n\n⏰ Not approved in time, so nothing was ordered.`);
  }
  const approved = counts.filter((c) => c.state === "approved");
  return done({ approved: approved.map((c) => c.id), skipped: counts.filter((c) => c.state === "skipped").map((c) => c.id), fmt: { counts: `${approved.length} approved (${approved.filter((c) => c.email).length} to email) · ${counts.length - approved.length} skipped` } });
}

/** The weekday of the outlet's unconfirmed big order. */
const bigDay = (c: StockCount) => DAY_SHORT.findIndex((d) => c.bigWhat?.startsWith(`${d}'s`));

/** A tap on the order check: ok, wi (what if), keep, inc (include the big order), save (drafts), mail, skip. */
export async function decideInventory(store: Store, id: string, choice: string, ctx: Ctx): Promise<string> {
  const c = (store.inventory ?? []).find((x) => x.id === id);
  if (!c) return "That order check is too old.";
  if (!mine(ctx, c.outlet)) return "Another manager looks after this outlet.";
  if (c.state !== "approve") return c.state === "skipped" && c.note === "not approved in time" ? "This one timed out, so nothing was ordered." : "You've already answered this one.";
  const plan = (which: "current" | "whatif") => (which === "whatif" && c.whatIf ? c.whatIf : c.plan!);
  const ready = async (which: "current" | "whatif") => {
    c.choice = which;
    const p = plan(which);
    if (!p.suppliers.length) {
      Object.assign(c, { state: "skipped", note: "nothing to order" });
      await say(c, ctx, `✅ Nothing to order for ${escapeHtml(c.outlet)} today.`);
      return "Nothing to order.";
    }
    await say(c, ctx, recapText(c, p), [[btn(c, "📄 Confirm and save email drafts", "save")], [btn(c, "✉️ Confirm and email suppliers", "mail")]]);
    return "Ready to confirm.";
  };
  switch (choice) {
    case "ok":
    case "keep":
      return ready("current");
    case "inc":
      return ready("whatif");
    case "wi": {
      if (!c.whatIf) return ready("current");
      await say(c, ctx, `🤔 <b>If ${escapeHtml(c.bigWhat ?? "the big order")} is confirmed</b>\n\n${planText(c, c.whatIf, c.plan)}`, [[btn(c, "Keep current plan", "keep")], [btn(c, "Include the big order", "inc")]]);
      return "Here's what changes.";
    }
    case "save":
    case "mail":
      Object.assign(c, { state: "approved", email: choice === "mail", choice: c.choice ?? "current" });
      if (c.messageId && c.text) await ctx.io.editManager(c.chat, c.messageId, `${c.text}\n\n⏳ Confirmed. ${choice === "mail" ? "Emailing the suppliers…" : "Saving the drafts…"}`);
      c.text = undefined;
      return "Confirmed.";
    case "skip":
      Object.assign(c, { state: "skipped", note: "skipped by the manager" });
      if (c.messageId && c.text) await ctx.io.editManager(c.chat, c.messageId, `${c.text}\n\nSkipped today. Nothing was ordered.`);
      return "Skipped.";
    default:
      return "I didn't understand that button.";
  }
}

type Email = { outlet: string; supplier: string; to: string; subject: string; body: string; status: "sent" | "draft" | "failed"; error?: string };

/** Gmail → Email the Suppliers: one email per supplier for each approved order (or saved as drafts). Then the Delivery records. */
async function sendOrderEmails(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const counts = countsOf(store, input.approved).filter((c) => c.state === "approved");
  const inbox = orderInbox();
  const ready = emailConfigured();
  const emails: Email[] = [];
  const orders: string[] = [];
  for (const c of counts) {
    const p = c.choice === "whatif" && c.whatIf ? c.whatIf : c.plan!;
    let failed = 0;
    for (const s of p.suppliers) {
      const { subject, body } = orderEmail(c, s);
      const e: Email = { outlet: c.outlet, supplier: s.name, to: inbox, subject, body, status: "draft" };
      if (c.email) {
        try {
          if (!ready) throw new Error("Email isn't set up yet (RESEND_API_KEY and MONCAFE_ORDER_EMAIL_TO in .env.local)");
          await sendEmail({ to: inbox, subject, text: body, fromName: `${restaurantName()} ${c.outlet}` });
          e.status = "sent";
        } catch (err) {
          Object.assign(e, { status: "failed", error: err instanceof Error ? err.message : String(err) });
          failed++;
        }
      }
      emails.push(e);
    }
    const head = `✅ <b>Order confirmed · ${escapeHtml(p.label)} · ${usd(p.total)}</b>\n${escapeHtml(c.outlet)}`;
    const how = !c.email ? "📄 Supplier email drafts are saved in KoreFi (Dashboards → Stock & orders)." : failed ? `⚠️ ${failed} of ${p.suppliers.length} emails weren't sent: ${escapeHtml(emails.find((x) => x.status === "failed")?.error ?? "")}. The drafts are saved in KoreFi.` : `✉️ Suppliers emailed. Please check each order when it arrives.\n<i>Demo: the emails went to the test inbox, not to the suppliers.</i>`;
    await ctx.io.manager(c.chat, `${head}\n${how}`);
    // The delivery check (Auto ordering's nodes) works on these.
    const lines: OrderLine[] = p.suppliers.flatMap((s) =>
      s.lines.map((l) => {
        const it = c.items.find((i) => i.key === l.key)!;
        return { supplier: s.name, item: l.name, qty: l.cases, unit: it.pack > 1 ? (l.cases === 1 ? "case" : "cases") : unitName(it, l.cases) };
      }),
    );
    const sc: StockCheck = { id: String(store.nextId++), outlet: c.outlet, date: c.date, person: c.person, suppliers: p.suppliers.map((s) => s.name), usualLines: lines, notes: {}, state: "sent", lines, unknown: [], chat: c.chat };
    store.stock = [...(store.stock ?? []), sc];
    c.orders = [sc.id];
    orders.push(sc.id);
  }
  const sent = emails.filter((e) => e.status === "sent").length;
  return {
    orders,
    emails,
    report: inventoryReport(store, ids(input.counts), (Array.isArray(input.nobody) ? input.nobody : []).map(String), emails),
    fmt: {
      counts: counts.length ? `${sent} emailed · ${emails.filter((e) => e.status === "draft").length} drafts · ${emails.filter((e) => e.status === "failed").length} failed` : "Nothing approved",
      total: counts.length ? `Ordered ${usd(counts.reduce((s, c) => s + ((c.choice === "whatif" && c.whatIf ? c.whatIf : c.plan)?.total ?? 0), 0))} · ${sent ? `${sent} supplier emails sent` : "drafts only"}` : "Nothing ordered today",
      lines: emails.map((e) => `${e.outlet} → ${e.supplier}: ${e.status === "sent" ? `sent to ${e.to}` : e.status === "draft" ? "draft saved" : `not sent (${e.error})`}`).join("\n"),
    },
  };
}

/** What the Stock & orders dashboard draws: each asked outlet's count, plan and emails. */
export type InventoryReport = {
  date: string;
  dateLabel: string;
  nobody: string[];
  outlets: {
    outlet: string;
    person: string;
    state: StockCount["state"];
    note?: string;
    counted: number;
    total: number;
    plan: string | null;
    choice: string | null;
    orderTotal: number;
    items: { name: string; unit: string; count: number | null; keep: number; status: PlanLine["status"] | null; why: string; cases: number; supplier: string; cost: number }[];
    suppliers: { name: string; arrives: string; orderBy: string; total: number; lines: string; email: Email["status"] | null }[];
  }[];
  totals: { ordered: number; emailed: number; drafts: number; odd: number; fixed: number };
};

export function inventoryReport(store: Store, countIds: string[], nobody: string[], emails: Email[] = []): InventoryReport {
  const counts = countsOf(store, countIds);
  const date = counts[0]?.date ?? "";
  const outlets = counts.map((c) => {
    const p = c.state === "approved" && c.choice === "whatif" && c.whatIf ? c.whatIf : c.plan;
    return {
      outlet: c.outlet,
      person: c.person,
      state: c.state,
      note: c.note,
      counted: Object.keys(c.counts).length,
      total: c.items.length,
      plan: p?.label ?? null,
      choice: c.choice ?? null,
      orderTotal: c.state === "approved" ? (p?.total ?? 0) : 0,
      items: c.items.map((it) => {
        const l = p?.lines.find((x) => x.key === it.key);
        return { name: it.name, unit: unitName(it) || "each", count: c.counts[it.key] ?? null, keep: it.keep, status: l?.status ?? null, why: l?.why ?? "", cases: l?.cases ?? 0, supplier: it.supplier, cost: l?.cost ?? 0 };
      }),
      suppliers: (p?.suppliers ?? []).map((s) => ({ name: s.name, arrives: s.arrivesText, orderBy: s.orderBy, total: s.total, lines: s.lines.map((l) => l.text).join(", "), email: emails.find((e) => e.outlet === c.outlet && e.supplier === s.name)?.status ?? null })),
    };
  });
  return {
    date,
    dateLabel: date ? dayText(date) : "",
    nobody,
    outlets,
    totals: { ordered: outlets.reduce((s, o) => s + o.orderTotal, 0), emailed: emails.filter((e) => e.status === "sent").length, drafts: emails.filter((e) => e.status === "draft").length, odd: counts.reduce((s, c) => s + c.odd, 0), fixed: counts.reduce((s, c) => s + c.fixed, 0) },
  };
}

/** The Inventory agent's nodes, by piece/op. The count and approval nodes wait (the run pauses). */
// ───────── The Daily Inventory Check sheet ─────────
// Three tabs laid out exactly like the HolyShred sample (Restaurant Tennessee - Daily Inventory Check): Week ahead,
// Daily count, Orders by supplier. One outlet, as the sample is one kitchen. Column widths are the sample's.

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Wed 2 Dec". */
const sheetDay = (iso: string) => `${DAY_SHORT[dowOf(iso)]} ${+iso.slice(8, 10)} ${MONTH_SHORT[+iso.slice(5, 7) - 1]}`;
/** "4:00 PM". */
const clockText = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, "0")} ${min < 720 ? "AM" : "PM"}`;
/** Excel character widths → pixels. */
const px = (...wch: (number | null)[]) => wch.map((w) => (w ? Math.round(w * 7 + 5) : null));
const pct = (part: number, whole: number) => `${whole ? Math.round((part / whole) * 100) : 0}%`;
export const SHEET_TABS = { week: "Week ahead", count: "Daily count", orders: "Orders by supplier" } as const;

/** The outlet the sheet is for: the step's, else the one with a big order coming, else the first. */
function sheetOutlet(want: unknown, outlets: string[], big: BigOrder[] = []) {
  const w = String(want ?? "").trim();
  return outlets.find((o) => keyOf(o) === keyOf(w)) ?? outlets.find((o) => big.some((b) => b.outlet === o)) ?? outlets[0];
}

/** Week ahead: today and the 6 days after it (the run is at 7 AM, so today's sales are still ahead). */
export function weekAheadTab(d: OutletDemand, outlet: string, now: Date, days = 7): TabWrite {
  const today = localDay(now);
  const rows: SheetCell[][] = [[`Week ahead · ${outlet} · today is ${DAY_LONG[dowOf(today)]} ${+today.slice(8, 10)} ${MONTH_SHORT[+today.slice(5, 7) - 1]}, ${timeWord(now.getHours() * 60 + now.getMinutes())}`], [], ["Prep day", "Catering status", "Booked catering (firm)", "Delivery apps (forecast)", "Walk-in (forecast)", "Total meals", "Not yet confirmed", "Share firm"]];
  const highlight: number[] = [];
  const sum = [0, 0, 0, 0, 0];
  for (let i = 0; i < days; i++) {
    const firm = Math.round(d.bigQty[i] ?? 0);
    const apps = Math.round(d.apps?.[i] ?? 0);
    const walkIn = Math.round(d.sold[i] ?? 0) - apps;
    const open = Math.round(d.extraQty[i] ?? 0);
    const total = firm + apps + walkIn;
    if (open) highlight.push(rows.length);
    rows.push([sheetDay(addDays(today, i)), firm && open ? "Catering partly final" : firm ? "Catering final" : open ? "Catering not confirmed" : "Forecast only", firm, apps, walkIn, total, open, pct(firm, total)]);
    [firm, apps, walkIn, total, open].forEach((v, k) => (sum[k] += v));
  }
  const total = rows.length;
  rows.push(["Total", "", sum[0], sum[1], sum[2], sum[3], sum[4], pct(sum[0], sum[3])], [], ["How the agent works out demand"]);
  rows.push(
    ["1. Booked orders are firm: catering platforms, pre-orders and events."],
    ["2. The rest is a forecast: the average of the same weekday over the last 4 weeks of delivery-app and walk-in (POS) sales."],
    ["3. Meals are turned into ingredients with the kitchen's recipes, then compared with the latest stock count, buffers and each supplier's delivery time."],
    ["4. Not-yet-confirmed orders are left out unless the owner asks the what-if question."],
  );
  return { tab: SHEET_TABS.week, index: 1, rows, title: [0], header: [2], bold: [total, total + 2], highlight, widths: px(21, 21, 16, 16, 16, 16, 16, 16) };
}

/** The plan the manager went with (the what-if when they picked it). */
const chosenPlan = (c: StockCount) => (c.choice === "whatif" && c.whatIf ? c.whatIf : c.plan);

/** Daily count: each item's count against its buffer, the suggested order and what the manager approved, in cases. */
export function dailyCountTab(items: StockItem[], c: StockCount | null): TabWrite {
  const rows: SheetCell[][] = [["Ingredient", "Count unit", "Buffer stock", "Supplier", "Today's count", "Status", "Suggested order (cases)", "Approved (cases)"]];
  const approved = c?.state === "approved" ? chosenPlan(c) : undefined;
  for (const it of c?.items ?? items) {
    const n = c?.counts[it.key];
    const line = (p?: Plan) => p?.lines.find((l) => l.key === it.key);
    const suggested = line(c?.plan)?.cases;
    rows.push([it.name, it.unit, it.keep, it.supplier, n ?? "", n == null ? "Not counted" : n < it.keep ? "Below buffer" : "OK", suggested ?? "", approved ? (line(approved)?.cases ?? 0) : c?.state === "skipped" ? 0 : ""]);
  }
  return { tab: SHEET_TABS.count, index: 2, rows, header: [0], widths: px(22.18, null, null, 18.45, null, 20.91, 20.91, 20.91) };
}

/** A supplier's order email, as sent (the sheet's copy has no demo note). */
function orderEmail(c: StockCount, s: SupplierOrder, demo = true) {
  const when = dayText(addDays(c.date, s.arrives));
  const subject = `Order for ${restaurantName()} ${c.outlet}, delivery ${when}`;
  const lines = s.lines.map((l) => `- ${casesWord(c.items.find((i) => i.key === l.key)!, l.cases)} ${l.name}`).join("\n");
  const body = `Hi ${s.name} team,\n\nPlease deliver to ${restaurantName()} ${c.outlet} on ${when}:\n${lines}\n\nThank you,\n${restaurantName()} ${c.outlet}${demo ? `\n\n(KoreFi test: this order went to a test inbox, not to ${s.name}.)` : ""}`;
  return { subject, body };
}

/** Orders by supplier: one row per supplier with something to order, and the email ready to copy. */
export function ordersTab(c: StockCount | null, rules: SupplierRule[]): TabWrite {
  const rows: SheetCell[][] = [["Supplier", "Delivery time", "Order by", "Arrives", "Total ($)", "Email (copy and send)"]];
  const p = c && chosenPlan(c);
  for (const s of c && p ? p.suppliers : []) {
    const rule = supplierOf(rules, s.name);
    const e = orderEmail(c!, s, false);
    rows.push([s.name, rule.lead <= 0 ? "Same day" : rule.lead === 1 ? "Next day" : `${rule.lead} days`, rule.cutoff != null ? clockText(rule.cutoff) : "", DAY_SHORT[dowOf(addDays(c!.date, s.arrives))], Math.round(s.total * 100) / 100, `Subject: ${e.subject}\n\n${e.body}`]);
  }
  return { tab: SHEET_TABS.orders, index: 3, rows, header: [0], wrap: true, widths: px(18.25, 12, 12, 12, 12, 47) };
}

const sheetOf = (input: Record<string, unknown>) => {
  const sheet = String(input.sheet ?? "").trim();
  if (!sheet) throw new Error("Add the Google Sheet link.");
  return sheet;
};

/** Writes tabs; never stops the run (the count and the order go on without the sheet). */
async function writeTabs(sheet: string, tabs: TabWrite[], summary: string) {
  const names = tabs.map((t) => `"${t.tab}"`).join(" and ");
  const base = { sheet, tabs: tabs.map((t) => ({ tab: t.tab, rows: t.rows })), summary };
  if (!sheetWriterConfigured()) return { ...base, written: false, fmt: { counts: `Not written: the Sheets writer isn't set up (MONCAFE_SHEETS_WEBHOOK)`, lines: summary } };
  try {
    await writeSheetTabs(sheet, tabs);
    return { ...base, written: true, fmt: { counts: `Wrote ${names}`, lines: summary } };
  } catch (e) {
    return { ...base, written: false, error: (e as Error).message, fmt: { counts: `Not written: ${(e as Error).message}`, lines: summary } };
  }
}

/** Google Sheets → Update the Week Ahead Tab (right after the forecast, so it's there even if nobody counts). */
async function updateWeekAhead(input: Record<string, unknown>, ctx: Ctx) {
  const demand = (input.demand && typeof input.demand === "object" ? input.demand : null) as Record<string, OutletDemand> | null;
  if (!demand || !Object.keys(demand).length) throw new Error("This step needs Get Sales Forecast's demand.");
  const outlet = sheetOutlet(input.outlet, Object.keys(demand), Object.values(demand).flatMap((d) => d.big));
  const tab = weekAheadTab(demand[outlet], outlet, ctx.now);
  const [meals, open] = tab.rows.slice(3, 10).reduce<number[]>((s, r) => [s[0] + Number(r[5]), s[1] + Number(r[6])], [0, 0]);
  return { outlet, ...(await writeTabs(sheetOf(input), [tab], `${outlet}: ${fmtNum(meals)} items over the next 7 days${open ? ` · ${fmtNum(open)} not confirmed yet` : ""}`)) };
}

/** Google Sheets → Update the Daily Count and Orders Tabs (after the manager's decision and the emails). */
async function updateCountSheet(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const counts = countsOf(store, input.counts);
  const outlet = sheetOutlet(input.outlet, counts.length ? counts.map((c) => c.outlet) : ctx.knowledge.outlets.map((o) => o.name), bigOrdersOf(ctx.knowledge, MENU.map((m) => m.name), ctx.knowledge.outlets.map((o) => o.name)));
  const c = [...counts].reverse().find((x) => x.outlet === outlet) ?? null;
  const counted = c ? Object.keys(c.counts).length : 0;
  const p = c && chosenPlan(c);
  const summary = !c ? `${outlet}: not asked to count today` : `${outlet}: ${counted} of ${c.items.length} counted · ${c.state === "approved" && p ? `${usd(p.total)} approved` : c.state === "skipped" ? "skipped" : "not approved yet"}`;
  return { outlet, ...(await writeTabs(sheetOf(input), [dailyCountTab(stockItemsOf(ctx.knowledge), c), ordersTab(c, suppliersOf(ctx.knowledge))], summary)) };
}

export const INVENTORY_STEPS = ["telegram-bot/ask_stock_list", "korefi/get_stock_items", "korefi/get_menu_usage", "korefi/get_sales_forecast", "google-sheets/update_week_ahead", "google-sheets/update_count_sheet", "telegram-bot/ask_count", "wait/wait_for_count", "telegram-bot/tell_no_count", "korefi/order_maths", "korefi/supplier_recap", "telegram-bot/approve_order", "gmail/send_order_emails"];

export async function inventoryStep(key: string, input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): Promise<StepResult> {
  switch (key) {
    case "korefi/get_stock_items":
      return done(getStockItems(ctx));
    case "korefi/get_menu_usage":
      return done(getUsage(input, ctx));
    case "korefi/get_sales_forecast":
      return done(getDemand(input, ctx));
    case "google-sheets/update_week_ahead":
      return done(await updateWeekAhead(input, ctx));
    case "google-sheets/update_count_sheet":
      return done(await updateCountSheet(input, store, ctx));
    case "telegram-bot/ask_count":
      return done(await askCount(input, store, ctx));
    case "wait/wait_for_count":
      return waitForCount(input, store, ctx, gate);
    case "telegram-bot/tell_no_count":
      return done(await tellNoCount(input, store, ctx));
    case "korefi/order_maths":
      return done(orderMaths(input, store, ctx));
    case "korefi/supplier_recap":
      return done(supplierRecap(input, store));
    case "telegram-bot/approve_order":
      return approveOrder(input, store, ctx, gate);
    case "gmail/send_order_emails":
      return done(await sendOrderEmails(input, store, ctx));
    default:
      throw new Error(`Unknown inventory step "${key}".`);
  }
}

/** Whether a paused Inventory node can go on (checked on every tick, reads only). */
export function inventoryWaitOver(key: string, input: Record<string, unknown>, store: Store, now: number, since: number): boolean {
  if (key === "wait/wait_for_count") return now >= since + minutes(input.minutes, 15) || !countsOf(store, input.counts).some((c) => c.state === "asked");
  if (key === "telegram-bot/approve_order") return now >= since + minutes(input.minutes, 240) || !countsOf(store, input.plans).some((c) => c.state === "approve");
  return true;
}

// ───────── What staff say ─────────

const NUMBER_WORDS: Record<string, number> = { zero: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, half: 0.5 };
export { ALIASES, UNIT_RE, type Said };

/** Counts in a message: "whole milk 6, oat milk four", "6 gallons of whole milk", "keep almond croissants 60", or bare numbers. */
export function readCount(text: string, items: StockItem[]): { said: Said[]; bare: number[] } {
  const t = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\b(?:a|one) and a half\b/g, "1.5")
    .replace(/\b[a-z]+\b/g, (w) => (w in NUMBER_WORDS ? String(NUMBER_WORDS[w]) : w));
  const said: Said[] = [];
  const bare: number[] = [];
  const parts = t
    .split(/[,;\n]|\band\b|&|\.(?!\d)/)
    .flatMap((p) => p.split(new RegExp(`(?<=\\d)\\s+(?!(?:${UNIT_RE}|of)\\b)(?=[a-z])`)))
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const n = /(\d+(?:\.\d+)?)/.exec(part);
    if (!n) continue;
    const unit = new RegExp(`\\d\\s*(${UNIT_RE})\\b`).exec(part)?.[1] ?? "";
    const words = part.replace(/\d+(?:\.\d+)?/g, " ").replace(new RegExp(`\\b(?:${UNIT_RE}|of|keep|we have|got|left)\\b`, "g"), " ");
    const item = /[a-z]{3,}/.test(words) ? matchName(words, items, (i) => i.name, ALIASES) : undefined;
    if (item) said.push({ item, qty: Number(n[1]), unit, keep: /\bkeep\b/.test(part) });
    else if (!/[a-z]{3,}/.test(words)) bare.push(...[...part.matchAll(/\d+(?:\.\d+)?/g)].map((x) => Number(x[0])));
  }
  return { said, bare };
}

const QUESTION = /\?\s*$|^(?:what|which|how|why|where|when|who|do|does|is|are|can|should)\b/i;

/** Waiting on this person for today's count: their next message may be it. */
export const countingNow = (store: Store, name: string, now = new Date()) => (store.inventory ?? []).some((c) => c.person === name && c.date === localDay(now) && (c.state === "asked" || c.state === "counted"));

/** What happened to one number: saved (`note`: how it was said, " (2 cases)"; `from`: another size it was said in, "300 g"), odd and held for a yes, or in a unit that doesn't fit. */
export type Applied = { item: StockItem } & ({ is: "saved"; qty: number; note: string; from?: string; changed: boolean } | { is: "odd"; qty: number; limit: number } | { is: "unit"; said: number; unit: string });

/** Saves the numbers someone gave for their count: cases and units worked out, odd ones held in `pending`. For messages and calls alike. `most`: too many, for an item with no usual amount. */
export function applyCounts(c: StockCount, all: Said[], most?: (i: StockItem) => number): Applied[] {
  return all.map((s): Applied => {
    const it = s.item;
    const u = s.unit;
    const qty = inCountUnits(s);
    if (qty == null) return { item: it, is: "unit", said: s.qty, unit: u };
    const cases = /^(?:case|box)/.test(u) && it.pack > 1;
    const from = !cases && Math.abs(qty - s.qty) > 1e-9 ? `${fmtNum(s.qty)} ${u}` : undefined;
    const note = cases ? ` (${plural(s.qty, "case")}${s.loose ? ` ${s.loose < 0 ? "less" : "and"} ${fmtNum(Math.abs(s.loose))}` : ""})` : from ? ` (${from})` : "";
    const limit = Math.max(it.shelf ?? 0, it.keep * 4) || (it.high ?? most?.(it) ?? 0);
    delete c.na?.[it.key];
    if (limit && qty > limit && !s.keep && c.pending[it.key] !== qty) {
      c.pending[it.key] = qty;
      c.odd++;
      return { item: it, is: "odd", qty, limit };
    }
    delete c.pending[it.key];
    const changed = it.key in c.counts && c.counts[it.key] !== qty;
    if (changed) c.fixed++;
    c.counts[it.key] = qty;
    return { item: it, is: "saved", qty, note, from, changed };
  });
}

/**
 * A staff member's message, if it's about their stock count: counts saved, odd numbers held, units checked, and a reply
 * with what's still missing. `voice`: the words were heard from a voice note. `reply`: where to answer (default: the
 * staff group). False: it isn't for the count.
 */
export async function inventorySays(store: Store, name: string, text: string, ctx: Ctx, opts: { voice?: boolean; reply?: (html: string) => Promise<void> } = {}): Promise<boolean> {
  const c = (store.inventory ?? []).filter((x) => x.person === name && x.date === localDay(ctx.now) && (x.state === "asked" || x.state === "counted")).at(-1);
  if (!c) return false;
  const reply = opts.reply ?? ((html: string) => ctx.io.group(html));
  const { said, bare } = readCount(text, c.items);
  const question = QUESTION.test(text.trim()) && !said.length;
  if (!said.length && !bare.length && !question) return false;
  c.heard++;
  if (opts.voice) c.voice++;
  const heard = opts.voice ? `🎙 “${escapeHtml(text.trim())}”\n\n` : "";
  let answer = "";
  if (question) {
    const a = ctx.answer ? await ctx.answer(text).catch(() => null) : null;
    answer = `💬 ${escapeHtml(a ?? "I can't answer that one. Check with your manager.")}\n\n`;
    if (!said.length && !bare.length) {
      await reply(`${heard}${answer}${progressLine(store, c)}`);
      return true;
    }
  }
  const updated: string[] = [];
  const warnings: string[] = [];
  const missing = () => c.items.filter((i) => !(i.key in c.counts) && !(i.key in c.pending));
  // Bare numbers go to what's still missing, in the order it was asked; then to the odd numbers.
  const queue = [...missing(), ...c.items.filter((i) => i.key in c.pending)];
  const all: Said[] = [...said, ...bare.slice(0, queue.length).map((qty, k) => ({ item: queue[k], qty, unit: "", keep: false }))];
  if (c.state === "counted") c.state = "asked";
  for (const r of applyCounts(c, all)) {
    const name = escapeHtml(r.item.name);
    if (r.is === "unit") warnings.push(`❓ ${name}: you said ${fmtNum(r.said)} ${escapeHtml(r.unit)}. How many ${escapeHtml(unitName(r.item) || r.item.name.toLowerCase())}?`);
    else if (r.is === "odd") warnings.push(`⚠️ ${name} ${escapeHtml(amountText(r.item, r.qty))}? Usually up to ${fmtNum(r.limit)}. Send the right number, or say “keep ${escapeHtml(r.item.name.toLowerCase())} ${fmtNum(r.qty)}”.`);
    else if (r.changed || r.note) updated.push(`✏️ ${r.changed ? "Updated: " : ""}${name} ${escapeHtml(amountText(r.item, r.qty))}${escapeHtml(r.note)}`);
  }
  const left = missing();
  const complete = !left.length && !Object.keys(c.pending).length;
  if (complete) c.state = "counted";
  const counted = c.items.filter((i) => i.key in c.counts).map((i) => `• ${escapeHtml(i.name)} ${escapeHtml(amountText(i, c.counts[i.key]))}`);
  const head = complete ? `✅ ${tag(store, c.person)}, all ${c.items.length} counted for ${escapeHtml(c.outlet)}. Sent to your manager.` : `✅ ${tag(store, c.person)}, got ${counted.length} of ${c.items.length} for ${escapeHtml(c.outlet)}`;
  const asks = left.map((i) => `❓ ${escapeHtml(i.name)} – how many ${escapeHtml(unitName(i) || i.name.toLowerCase())}?`);
  const tail = complete ? "Wrong one? Just say it again, like “whole milk 4”." : `${asks.length ? "Reply with just the numbers, in this order. " : ""}Wrong one? Just say it again, like “whole milk 4”.`;
  const blocks = [updated.join("\n"), `${head}\n${counted.join("\n")}`, asks.join("\n"), warnings.join("\n"), tail].filter(Boolean);
  await reply(`${heard}${answer}${blocks.join("\n\n")}`);
  return true;
}

function progressLine(store: Store, c: StockCount) {
  const n = Object.keys(c.counts).length;
  return n === c.items.length ? `✅ All ${c.items.length} counted for ${escapeHtml(c.outlet)}.` : `${tag(store, c.person)}, ${n} of ${c.items.length} counted so far.`;
}

// ───────── Demo bots ─────────

/** What the demo bots find on the shelf: about a day and a half of stock, so some items need ordering and some don't. */
const DEMO_COUNT: Record<string, number> = { wholemilk: 12, oatmilk: 9, espressobeans: 3, matcha: 1, buttercroissants: 50, almondcroissants: 20, avocados: 15 };
/** A bot's count, in three messages: two items; the rest with one odd number (ten times too many); the fix. */
function botCount(step: number, items: StockItem[]): string {
  // Close names count too: a list set up in chat may say "Oat milk cartons".
  const demo = (i: StockItem) => DEMO_COUNT[i.key] ?? Object.entries(DEMO_COUNT).find(([k]) => i.key.startsWith(k) || k.startsWith(i.key))?.[1];
  const n = (i: StockItem) => demo(i) ?? Math.max(1, Math.round(i.keep * 1.5));
  const [a, b, ...rest] = items;
  // Only an item with a usual amount can have too many.
  const odd = rest.filter((i) => i.keep || i.shelf).at(-2) ?? rest.at(-1);
  if (step === 1) return `${a.name} ${n(a)}, ${b.name.toLowerCase()} ${n(b)}`;
  if (step === 2) return rest.map((i) => `${i.name} ${i === odd ? n(i) * 10 : n(i)}`).join(", ");
  return odd ? `${odd.name} ${n(odd)}` : "";
}

/** A demo bot's scripted count reply, when it's due. */
export async function runCountJob(store: Store, j: Job, ctx: Ctx) {
  if (ctx.now.getTime() - j.at > 3 * 3_600_000) return;
  const c = (store.inventory ?? []).find((x) => x.id === j.problem);
  if (!c || c.state !== "asked") return;
  const step = j.step ?? 1;
  const text = botCount(step, c.items);
  if (!text) return;
  await ctx.io.staff(c.person, text);
  await inventorySays(store, c.person, text, ctx);
  if (c.state === "asked" && step < 3) store.queue.push({ at: ctx.now.getTime() + REPLY_IN, do: "count-reply", person: c.person, week: j.week, problem: c.id, step: step + 1 });
}

// Mon' Cafe's food and staff cost settings. One place holds them: the Daily P&L agent's "Build the P&L" step, so the
// agent, the P&L page (synced, components/mvp3/AgentsProvider) and Telegram ("food 32%") always agree.
// Same meaning as lib/finance/costSettings: food is a % of sales; staff a % of sales or a fixed amount per store, per month.

import { db } from "./db";
import { skillFlow } from "./agents";
import { fromSteps, toSteps, type FlowDefinition } from "../pieces";
import { runFlow, type FlowRow } from "./engine";

export type Costs = { food: { mode: "pct"; value: number }; staff: { mode: "pct" | "month"; value: number } };
export const TYPICAL_COSTS: Costs = { food: { mode: "pct", value: 30 }, staff: { mode: "pct", value: 30 } };
const PNL = "channel-pnl";

const isBuild = (s: { piece: string; op: string }) => s.piece === "korefi" && s.op === "build_pnl";

function readFrom(def?: FlowDefinition): Costs | null {
  const s = def && toSteps(def).find(isBuild);
  if (!s) return null;
  const i = s.input;
  return {
    food: { mode: "pct", value: Number(i.food_pct ?? 30) },
    staff: i.staff_mode === "month" ? { mode: "month", value: Number(i.staff_month) || 0 } : { mode: "pct", value: Number(i.staff_pct ?? 30) },
  };
}

function writeTo(def: FlowDefinition, c: Costs): FlowDefinition {
  return fromSteps(toSteps(def).map((s) => (isBuild(s) ? { ...s, input: { ...s.input, food_pct: c.food.value, staff_mode: c.staff.mode, ...(c.staff.mode === "pct" ? { staff_pct: c.staff.value } : { staff_month: c.staff.value }) } } : s)));
}

export async function getCosts(): Promise<Costs> {
  const f = await skillFlow(PNL);
  return readFrom(f?.state?.published ?? f?.definition) ?? TYPICAL_COSTS;
}

/** Saves into the running (published) flow and the draft, so the next 8 AM run and the editor both have it. */
export async function setCosts(patch: Partial<Costs>): Promise<{ before: Costs; after: Costs }> {
  const f = await skillFlow(PNL);
  if (!f) throw new Error("The Daily P&L agent isn't set up.");
  const before = readFrom(f.state?.published ?? f.definition) ?? TYPICAL_COSTS;
  const after = { ...before, ...patch };
  await db.update<FlowRow>("mc_flows", f.id, { updated_at: new Date().toISOString(), definition: writeTo(f.definition, after), state: { ...f.state, ...(f.state?.published ? { published: writeTo(f.state.published, after) } : {}) } });
  return { before, after };
}

/**
 * After a cost change the Daily P&L runs again (its published version, as at 8 AM), so the report, the dashboard
 * and the Telegram P&L use the new costs right away. In the background: the flow sends its own P&L message.
 */
export async function rerunPnl(): Promise<boolean> {
  const f = await skillFlow(PNL);
  if (!f?.enabled || !f.state?.published) return false;
  void runFlow(f, "settings", { firedAt: new Date().toISOString(), reason: "cost settings changed" }).catch((e) => console.warn("[moncafe] P&L rerun failed:", e));
  return true;
}

export const costText =(c: Costs["food"] | Costs["staff"]) => (c.mode === "pct" ? `${c.value}% of sales` : `$${Math.round(c.value).toLocaleString("en-US")} a month per store`);

// ───────── Telegram ─────────

/** `by`: a change relative to the current value ("increase food by 2%"), +1 up or −1 down. */
export type CostCommand = { kind: "show" } | { kind: "set"; key: "food" | "staff"; mode: "pct" | "month"; value: number; by?: 1 | -1 } | { kind: "error"; message: string };

const FOOD = /\b(food|drinks?|cogs|ingredients?)\b/;
const STAFF = /\b(staff|labou?r|wages?|payroll|salar(y|ies))\b/;
const ASK = /\b(set|change|changed|update|make|switch|move|put|lower|raise|increase|decrease|reduce|bump|drop|cut)\b/;
const UP = /\b(increase|raise|bump|up)\b/;
const DOWN = /\b(decrease|lower|reduce|drop|cut|down)\b/;

/**
 * A Telegram message (typed, or a voice note's transcript) that sets or shows the costs; null for anything else,
 * which goes on to the flows. Takes plain requests anywhere in the sentence:
 * "costs" · "food 32%" · "staff $8,000 a month" · "/staff 9k monthly" · "set labor to 27%" · "increase food by 2%" ·
 * "On the P&L the food percentage is 30%, I want you to change it into 20%" (the last figure is the new one).
 * A question without a change word ("what did staff cost?") or a message without a figure isn't a command.
 */
export function parseCostCommand(text: string): CostCommand | null {
  const t = text.trim().toLowerCase().replace(/per ?cent/g, "%");
  if (/^\/?(costs?|cost settings)\s*[.!]?$/.test(t) || /\b(show|what are|tell me)\b.*\bcost settings\b/.test(t)) return { kind: "show" };
  const food = FOOD.test(t);
  const staff = STAFF.test(t);
  if (!food && !staff) return null;
  const leading = /^\/?(food|staff|labou?r|wages?|payroll|drinks?|cogs)\b/.test(t);
  if (!leading && !ASK.test(t)) return null;
  const figures = [...t.matchAll(/(\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?\s*(%|pc\b)?/g)];
  if (!figures.length) return null;
  if (food && staff) return { kind: "error", message: "Change one at a time, e.g. “food 32%”, then “staff 28%”." };
  const key = food ? "food" : "staff";
  // "by 2%" is a change; otherwise the last figure is the new value ("from 30% to 20%").
  const rel = /\bby\s+\$?\s*\d/.test(t) && (UP.test(t) || DOWN.test(t)) ? (DOWN.test(t) ? -1 : 1) : undefined;
  const m = rel ? figures.find((f) => t.slice(Math.max(0, (f.index ?? 0) - 4), f.index).includes("by")) ?? figures[figures.length - 1] : figures[figures.length - 1];
  const value = Math.round(Number(m[2].replace(/,/g, "")) * (m[3] ? 1000 : 1) * 10) / 10;
  const monthly = !!m[1] || /\b(a|per)\s+month\b|\/\s*month|\bmonthly\b|\bmo\b/.test(t);
  const mode = m[4] ? "pct" : monthly ? "month" : value <= 100 ? "pct" : "month";
  if (key === "food" && mode === "month") return { kind: "error", message: "Food & drink is set as a % of sales, e.g. “food 32%”." };
  if (!rel && mode === "pct" && (value <= 0 || value >= 100)) return { kind: "error", message: "Use a percent between 1 and 99, e.g. “staff 28%”." };
  if (value <= 0) return { kind: "error", message: "Use an amount above 0, e.g. “staff $8,000 a month”." };
  return { kind: "set", key, mode, value, ...(rel ? { by: rel } : {}) };
}

const LABEL = { food: "Food &amp; drink", staff: "Staff" } as const;
const HOW = "To change one, message e.g. “food 32%”, “staff 28%” or “staff $8,000 a month”.";

/** Runs a cost command and returns the bot's reply (Telegram HTML). */
export async function runCostCommand(cmd: CostCommand): Promise<string> {
  if (cmd.kind === "error") return `⚠️ ${cmd.message}`;
  if (cmd.kind === "show") {
    const c = await getCosts();
    return `🧮 <b>Your cost settings</b>\n🍳 Food &amp; drink: ${costText(c.food)}\n👥 Staff: ${costText(c.staff)}\n\n${HOW}`;
  }
  let value = cmd.value;
  if (cmd.by) {
    const cur = (await getCosts())[cmd.key];
    if (cur.mode !== cmd.mode) return `⚠️ ${cmd.key === "food" ? "Food &amp; drink" : "Staff"} is ${costText(cur)}, so change it with a ${cur.mode === "pct" ? "%" : "$ amount"}, e.g. “${cmd.key} ${cur.mode === "pct" ? "28%" : "$8,000 a month"}”.`;
    value = Math.round((cur.value + cmd.by * cmd.value) * 10) / 10;
    if (value <= 0 || (cmd.mode === "pct" && value >= 100)) return `⚠️ That would make it ${cmd.mode === "pct" ? `${value}%` : `$${value}`}. Use a value between 1 and 99%.`;
  }
  const setting = cmd.key === "food" ? { food: { mode: "pct" as const, value } } : { staff: { mode: cmd.mode, value } };
  const { before, after } = await setCosts(setting);
  const rerun = await rerunPnl();
  return `✅ <b>${LABEL[cmd.key]}</b> is now <b>${costText(after[cmd.key])}</b> (was ${costText(before[cmd.key])}).\n${rerun ? "🔄 Updating your Daily P&amp;L with it now. The new report follows in a moment, and the dashboard and P&amp;L page in KoreFi show it too." : "The Daily P&amp;L uses it from its next run, and the P&amp;L page in KoreFi shows it too."}`;
}

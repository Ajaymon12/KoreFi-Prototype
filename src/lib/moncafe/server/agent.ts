// The AI Agent step (ai → agent): plain-English instructions, plus a set of KoreFi tools the model may call
// (sales, chargebacks, costs, labor, knowledge). The tools are the same code the other steps run, so every figure
// comes from code; the model only decides what to look up and writes the words. After it answers, every number in
// its text is checked against what the tools returned: anything not found is listed as unverified on the run.
// Server only.

import { chatWithTools, type ChatMessage, type ToolSpec } from "./ai";
import { chargebackReport, PERIOD_LABEL, salesReport, type Period } from "./data";
import { getCosts } from "./costs";
import { getKnowledge, withKnowledge } from "./knowledge";
import { forecastFrom, getTimesheets, leakageFrom, watchOvertime } from "./labor";
import { db } from "./db";
import { figuresIn, numbersIn, sameFigure } from "../figures";
import { tzOr } from "../time";
import type { FlowRow } from "./engine";
import { fromSteps, toSteps, triggerLabel, type Step } from "../pieces";

type Tool = ToolSpec & { group: "sales" | "labor" | "base"; run: (args: Record<string, unknown>) => Promise<unknown> };

const PERIODS = Object.keys(PERIOD_LABEL) as Period[];
const periodArg = (a: Record<string, unknown>, fallback: Period): Period => (PERIODS.includes(a.period as Period) ? (a.period as Period) : fallback);

const TOOLS: Tool[] = [
  {
    group: "sales",
    name: "get_sales",
    description: "Mon' Cafe's sales for a period: totals (gross, net, fees, error charges, orders), each outlet split by channel (in-store and each delivery app), and day by day for periods longer than a day.",
    parameters: { type: "object", properties: { period: { type: "string", enum: PERIODS, description: "Which period. Default yesterday." } } },
    run: async (a) => salesReport(periodArg(a, "yesterday")),
  },
  {
    group: "sales",
    name: "get_chargebacks",
    description: "Chargebacks the delivery apps charged and what KoreFi won back, by outlet, app, dish, reason and week. The `fmt` field has ready-to-quote values.",
    parameters: { type: "object", properties: { period: { type: "string", enum: PERIODS, description: "Which period. Default last_week." } } },
    run: async (a) => chargebackReport(periodArg(a, "last_week")),
  },
  {
    group: "sales",
    name: "get_costs",
    description: "The owner's cost settings used in the P&L: food cost and staff cost (a % of sales or a monthly amount per store).",
    parameters: { type: "object", properties: {} },
    run: () => getCosts(),
  },
  {
    group: "labor",
    name: "check_labor",
    description: "Labor checks from clock-ins. kind=leakage: overtime, late clock-outs, overstaffing, skipped breaks, no-shows over the last 4 full weeks, with the cost of each. kind=forecast: next week's labor per shift against expected sales. kind=overtime: who will go over the weekly limit this week.",
    parameters: { type: "object", properties: { kind: { type: "string", enum: ["leakage", "forecast", "overtime"] } }, required: ["kind"] },
    run: async (a) => {
      const sheets = await getTimesheets(a.kind === "overtime" ? 1 : 4, new Date(), { current: a.kind === "overtime" });
      return a.kind === "forecast" ? forecastFrom(sheets.rows) : a.kind === "overtime" ? watchOvertime(sheets.rows) : leakageFrom(sheets.rows);
    },
  },
  {
    group: "base",
    name: "get_restaurant_info",
    description: "What the owner wrote in Settings: outlets and their hours, managers, menu, suppliers, order list, pay rates, labor limits, team notes.",
    parameters: { type: "object", properties: {} },
    run: () => getKnowledge(),
  },
];

export const TOOLSETS: Record<string, { label: string; groups: Tool["group"][] }> = {
  all: { label: "All KoreFi data", groups: ["sales", "labor", "base"] },
  sales: { label: "Sales, chargebacks and costs", groups: ["sales", "base"] },
  labor: { label: "Labor and staff", groups: ["labor", "base"] },
};

const RULES = `You are a KoreFi agent working for a restaurant owner.
- Look up every figure with the tools before you write it. Never guess or invent a number.
- Quote numbers exactly as the tools give them (prefer the ready-made text in "fmt" fields). Don't do your own arithmetic; if a figure you need isn't in the tool results, say it isn't available.
- Write plain text for a phone screen: short lines, no markdown tables, no headings. Dollar amounts like $1,234.
- KoreFi's team fixes things for the owner (disputes, reports), so report what you found; don't tell the owner to do work.`;

/** Long reports are cut so a prompt stays small; the model is told when it was. */
const MAX_TOOL_CHARS = 14_000;
const MAX_ROUNDS = 6;

export type AgentToolRun = { tool: string; args: Record<string, unknown>; ms: number; ok: boolean; error?: string };
export type AgentResult = { text: string; model: string; tools: AgentToolRun[]; numbers: { checked: number; unverified: string[] } };

export async function runAgent(opts: { instructions: string; data?: string; toolset?: string; model?: string }): Promise<AgentResult> {
  const groups = (TOOLSETS[opts.toolset ?? "all"] ?? TOOLSETS.all).groups;
  const r = await loop({
    system: await withKnowledge(RULES),
    messages: [{ role: "user", content: opts.data?.trim() ? `${opts.instructions}\n\nData from earlier steps:\n${opts.data}` : opts.instructions }],
    tools: TOOLS.filter((t) => groups.includes(t.group)),
    seen: opts.data ? [opts.data] : [],
    model: opts.model,
  });
  return { text: r.text, model: r.model, tools: r.tools, numbers: r.numbers };
}

type LoopResult = AgentResult & { stopped?: { tool: string; args: Record<string, unknown>; out: unknown } };

/**
 * The tool loop: the model calls tools until it answers in words. A tool marked `stop` ends the turn as soon as
 * it runs (asking the owner a question), and its call comes back as `stopped`.
 */
async function loop(o: { system: string; messages: ChatMessage[]; tools: (Tool | ChatTool)[]; seen?: unknown[]; model?: string }): Promise<LoopResult> {
  const messages: ChatMessage[] = [{ role: "system", content: o.system }, ...o.messages];
  const ran: AgentToolRun[] = [];
  const seen: unknown[] = o.seen ?? [];
  let model = o.model ?? "";

  for (let round = 0; round <= MAX_ROUNDS; round++) {
    // The last round goes without tools, so the model has to answer with what it has.
    const r = await chatWithTools({ messages, tools: round === MAX_ROUNDS ? [] : o.tools, model: o.model });
    model = r.model;
    if (!r.toolCalls.length) {
      if (!r.content) throw new Error("The AI agent finished without an answer.");
      return { text: r.content, model, tools: ran, numbers: checkNumbers(r.content, seen) };
    }
    messages.push({ role: "assistant", content: r.content || null, tool_calls: r.toolCalls });
    for (const call of r.toolCalls) {
      const tool = o.tools.find((t) => t.name === call.function.name);
      const t0 = Date.now();
      let args: Record<string, unknown> = {};
      let content: string;
      try {
        args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>;
        if (!tool) throw new Error(`There is no tool called ${call.function.name}.`);
        const out = await tool.run(args);
        ran.push({ tool: call.function.name, args, ms: Date.now() - t0, ok: true });
        if ("stop" in tool && tool.stop) return { text: r.content, model, tools: ran, numbers: checkNumbers(r.content, seen), stopped: { tool: tool.name, args, out } };
        seen.push(out);
        const json = JSON.stringify(out);
        content = json.length > MAX_TOOL_CHARS ? `${json.slice(0, MAX_TOOL_CHARS)}… (cut: ${json.length.toLocaleString("en-US")} characters in all)` : json;
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        content = JSON.stringify({ error });
        ran.push({ tool: call.function.name, args, ms: Date.now() - t0, ok: false, error });
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }
  throw new Error("The AI agent didn't finish.");
}

// ───────── Chat: answers, and builds flows ─────────

type ChatTool = ToolSpec & { stop?: boolean; run: (args: Record<string, unknown>) => Promise<unknown> };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SCHEDULE_PARAM = {
  type: "object",
  description: "When it runs, in the restaurant's time zone.",
  properties: {
    repeat: { type: "string", enum: ["daily", "weekly"] },
    day: { type: "string", enum: DAY_NAMES, description: "For weekly." },
    hour: { type: "integer", minimum: 0, maximum: 23 },
    minute: { type: "integer", minimum: 0, maximum: 59 },
  },
  required: ["repeat", "hour"],
};

const clock = (h: number, m: number) => `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;

/** The schedule trigger for { repeat, day, hour, minute }, named the way the canvas reads it. */
export function scheduleTrigger(a: Record<string, unknown>): Step {
  const hour = Math.min(23, Math.max(0, Math.round(Number(a.hour) || 0)));
  const minute = Math.min(59, Math.max(0, Math.round(Number(a.minute) || 0)));
  const day = DAY_NAMES.indexOf(String(a.day ?? ""));
  if (a.repeat === "weekly") {
    const d = day < 0 ? 1 : day;
    return { name: "trigger", displayName: `Every ${DAY_NAMES[d]} at ${clock(hour, minute)}`, piece: "schedule", op: "every_week", input: { day_of_the_week: String(d), hour, minute } };
  }
  return { name: "trigger", displayName: `Every day at ${clock(hour, minute)}`, piece: "schedule", op: "every_day", input: { hour, minute } };
}

/** A new flow from chat: schedule → AI Agent → Telegram (or no message). Saved off; the owner turns it on. */
export function draftSteps(a: Record<string, unknown>): Step[] {
  const toolset = TOOLSETS[String(a.toolset)] ? String(a.toolset) : "all";
  const steps: Step[] = [
    scheduleTrigger((a.schedule ?? {}) as Record<string, unknown>),
    { name: "step_1", displayName: String(a.step_name || "Do the job"), piece: "ai", op: "agent", input: { instructions: String(a.instructions ?? ""), tools: toolset } },
  ];
  if (a.send_to !== "none") steps.push({ name: "step_2", displayName: "Send to Telegram", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "", text: "{{step_1['text']}}" } });
  return steps;
}

const flowLink = (id: string) => `/agent?id=flow:${id}&tab=workflow`;

const CHAT_TOOLS: ChatTool[] = [
  {
    name: "ask_owner",
    stop: true,
    description: "Ask the owner one short multiple-choice question and wait for the answer. Use it before draft_flow when when-it-runs or where-it-goes isn't clear. At most 2 questions per flow.",
    parameters: { type: "object", properties: { question: { type: "string" }, choices: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 } }, required: ["question", "choices"] },
    run: async (a) => a,
  },
  {
    name: "list_flows",
    description: "The owner's flows (agents): id, name, on or off, and when each runs.",
    parameters: { type: "object", properties: {} },
    run: async () => (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", order: "updated_at.desc" })).map((f) => ({ id: f.id, name: f.name, on: f.enabled, runs: triggerLabel(f.definition) })),
  },
  {
    name: "draft_flow",
    description:
      "Build a new flow that runs on a schedule: an AI Agent step does the job with KoreFi's data, then (optionally) sends the result to the owner's Telegram. It is saved switched OFF as a draft; the owner reviews and turns it on. Write `instructions` as the job for that agent, in plain English (what to look up, what to report, how short).",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short flow name, e.g. Monday chargebacks." },
        step_name: { type: "string", description: "Short name for the agent step, e.g. Sum up last week's chargebacks." },
        instructions: { type: "string" },
        toolset: { type: "string", enum: Object.keys(TOOLSETS) },
        schedule: SCHEDULE_PARAM,
        send_to: { type: "string", enum: ["telegram", "none"] },
      },
      required: ["name", "instructions", "schedule"],
    },
    run: async (a) => {
      if (!String(a.instructions ?? "").trim()) throw new Error("The flow needs instructions.");
      const definition = fromSteps(draftSteps(a));
      const row = await db.insert<FlowRow>("mc_flows", { org: "moncafe", name: String(a.name || "New flow").slice(0, 80), enabled: false, definition, state: { fromChat: true } });
      return { id: row.id, name: row.name, on: false, runs: triggerLabel(definition), link: flowLink(row.id) };
    },
  },
  {
    name: "change_flow_schedule",
    description: "Change when one of the owner's flows runs (a flow from list_flows that runs on a schedule). The change is saved as a draft: a flow that is on keeps its published schedule until the owner publishes.",
    parameters: { type: "object", properties: { flow_id: { type: "string" }, schedule: SCHEDULE_PARAM }, required: ["flow_id", "schedule"] },
    run: async (a) => {
      const f = (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", id: `eq.${String(a.flow_id)}` }))[0];
      if (!f) throw new Error("There is no flow with that id.");
      const steps = toSteps(f.definition);
      if (steps[0]?.piece !== "schedule") throw new Error(`${f.name} doesn't run on a schedule (it starts on ${triggerLabel(f.definition)}).`);
      steps[0] = scheduleTrigger((a.schedule ?? {}) as Record<string, unknown>);
      const definition = fromSteps(steps);
      await db.update<FlowRow>("mc_flows", f.id, { definition });
      return { id: f.id, name: f.name, on: f.enabled, runs: triggerLabel(definition), published: !!f.state?.published, link: flowLink(f.id) };
    },
  },
];

const CHAT_RULES = `${RULES}
- You also build automations ("flows"). When the owner asks for something on a schedule ("every Monday send me…"), build it with draft_flow. Never choose the day or time yourself: if the owner didn't say the time (and the day, for weekly), first ask with ask_owner, e.g. "When should it run?" with choices like "Monday 8 AM", "Monday 9 AM", "Friday 5 PM". Ask one question at a time, 2–4 short choices, at most 2 questions per flow. Without a stated destination, send it to Telegram. Drafts are saved OFF: say so, and that they can review it and turn it on.
- To change when an existing flow runs, find it with list_flows, then change_flow_schedule.
- Reply in 1–4 short sentences.`;

export type ChatTurn = { role: "user" | "assistant"; text: string };
export type ChatReply = AgentResult & { choices?: string[]; flow?: { id: string; name: string; on: boolean; runs: string; link: string } };

/** One owner message in the KoreFi chat (Mon' Cafe): answers from the data tools, or drafts and edits flows. */
export async function chatAgent(text: string, history: ChatTurn[] = [], now = new Date()): Promise<ChatReply> {
  let flow: ChatReply["flow"];
  // A flow the chat built or changed comes back with the reply, so the chat can link to it.
  const tools = CHAT_TOOLS.map((t): ChatTool => (t.name === "draft_flow" || t.name === "change_flow_schedule" ? { ...t, run: async (a) => (flow = (await t.run(a)) as ChatReply["flow"]) } : t));
  const r = await loop({
    system: `${await withKnowledge(CHAT_RULES)}\nToday is ${now.toLocaleDateString("en-US", { timeZone: tzOr((await getKnowledge().catch(() => null))?.timezone), weekday: "long", year: "numeric", month: "long", day: "numeric" })}.`,
    messages: [...history.slice(-8).map((t): ChatMessage => ({ role: t.role, content: t.text })), { role: "user", content: text }],
    tools: [...TOOLS, ...tools],
  });
  if (r.stopped?.tool === "ask_owner") {
    const a = r.stopped.args as { question?: string; choices?: unknown };
    const choices = Array.isArray(a.choices) ? a.choices.map(String).slice(0, 4) : [];
    return { ...r, text: String(a.question ?? r.text), choices, flow };
  }
  return { ...r, flow };
}

// ───────── Number check ─────────

/**
 * The figures the model wrote that no tool gave it (rules in lib/moncafe/figures: small counts and years are left
 * out; a value matches when it's the same once rounded, or within half a percent).
 */
export function checkNumbers(text: string, sources: unknown[]): { checked: number; unverified: string[] } {
  const known = numbersIn(sources).map((k) => k.value);
  const found = figuresIn(text);
  const unverified = found.filter((f) => !known.some((k) => sameFigure(f, k))).map((f) => f.text);
  return { checked: found.length, unverified: [...new Set(unverified)] };
}

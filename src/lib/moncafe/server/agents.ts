// A KoreFi agent's flow (e.g. Chargeback recovery, Daily P&L): the first ask creates it from its template, published
// and on, so the agent is live from the start; later asks return the same flow. Server only.

import { db } from "./db";
import { currentOrg, DEMO_ORG, isDemoOrg, restaurantName } from "./org";
import { fillSheetConnections, type FlowRow } from "./engine";
import { approvalsFor, fingerprint, sendingSteps } from "../access";
import { PAYOUT_DASHBOARD_STEP, TEMPLATES, fromSteps, toSteps, type FlowDefinition, type Step, type Template } from "../pieces";
import { byText, customerAgent, customerTemplates } from "../customer";
import { sendblueNumber } from "./sendblue";

/**
 * The labor agents read clock-ins from a Timesheets sheet (standing in for the POS) since 2026-12-07. Their flows
 * saved before then still read KoreFi's made-up clock-ins (korefi → Get Clock-ins): that step becomes the template's.
 */
const SHEET_CLOCKINS = new Set(["labor-leakage", "labor-forecast"]);
const VS_LINE_AFTER: Record<string, string> = { "labor-leakage": "{{step_2['fmt']['breaks']}}", "labor-forecast": "{{step_2['fmt']['changes']}}" };
/** The Chargeback agent's message said only "Top dish" until 2026-12-14: it's the dish with the most errors. */
const DISH_WAS = "Top dish: {{step_1['fmt']['topItem']}}";
const DISH_NOW = "Top dish with errors: {{step_1['fmt']['topItem']}}";
/** The approvals after that rename: a step approved as it was stays approved, since only KoreFi's label changed. */
const keepApproved = (approved: Record<string, string>, was: FlowDefinition, now: FlowDefinition) => {
  const before = new Map(sendingSteps(was).map((s) => [s.name, fingerprint(s)]));
  return { ...approved, ...Object.fromEntries(sendingSteps(now).filter((s) => approved[s.name] && approved[s.name] === before.get(s.name)).map((s) => [s.name, fingerprint(s)])) };
};

/**
 * The 7shifts piece became the generic Scheduling app piece on 2026-12-08 (restaurants use different apps): saved
 * steps keep their settings, with 7shifts as their app.
 */
function fromSevenShifts(s: Step): Step {
  if (s.piece !== "7shifts") return s;
  const input: Record<string, unknown> = { ...s.input, app: s.input.app ?? "7shifts" };
  if (input.source === "7shifts") input.source = "api";
  if (input.stands_in_for === "7shifts") input.stands_in_for = "scheduling app";
  return { ...s, piece: "scheduling", input, displayName: s.displayName.replace(/ from 7shifts$/, "") };
}

function upgrade(skill: string | undefined, saved: Step[], swap = true): Step[] {
  const steps = saved.map(fromSevenShifts);
  const t = TEMPLATES.find((x) => x.skillId === skill);
  if (!t) return steps;
  // Auto ordering was 3 nodes (one Check Stock did the rest in the chat) until 2026-12-08: it becomes the 15-node flow.
  if (skill === "auto-ordering" && steps.some((s) => s.piece === "korefi" && s.op === "check_stock")) return structuredClone(t.steps);
  // …and on 2026-12-11 the Inventory agent replaced it (count by voice, order from the sales forecast, real emails).
  if (skill === "auto-ordering" && !steps.some((s) => s.op === "order_maths")) return structuredClone(t.steps);
  // …and that day it gained the Daily Inventory Check sheet (Week ahead, Daily count, Orders by supplier, as the sample).
  if (skill === "auto-ordering" && !steps.some((s) => s.op === "update_count_sheet")) return structuredClone(t.steps);
  // …and the stock list set up in chat when My restaurant has none (asked of the manager in Telegram).
  if (skill === "auto-ordering" && !steps.some((s) => s.op === "ask_stock_list")) return structuredClone(t.steps);
  // Schedule agent 2 invited everyone by itself until 2026-12-08's demo feedback: now the manager taps Invite staff.
  if (skill === "schedule-2" && !steps.some((s) => s.op === "invite_staff" && s.input.when === "manager" && s.input.manager)) return structuredClone(t.steps);
  const step = swap && SHEET_CLOCKINS.has(skill!) ? t.steps.find((s) => s.name === "step_1") : undefined;
  const swapped = step ? steps.map((s) => (s.piece === "korefi" && s.op === "get_timesheets" ? { ...step, name: s.name, input: { ...step.input } } : s)) : steps;
  // Steps saved before they said what they stand in for (POS, payroll, delivery apps, inventory) take the template's:
  // sheet steps before 2026-12-07, the Ordering agent's Check Stock before 2026-12-08.
  return swapped.map((s) => {
    const was = !s.input.stands_in_for ? t.steps.find((x) => x.name === s.name && x.piece === s.piece && x.op === s.op)?.input.stands_in_for : undefined;
    if (was) return { ...s, input: { ...s.input, stands_in_for: was } };
    // Their Telegram message gains the schedule comparison line (fmt.vsSchedule), after the line it follows.
    const after = VS_LINE_AFTER[skill!];
    const text = String(s.input.text ?? "");
    if (skill === "chargebacks" && s.piece === "telegram-bot" && text.includes(DISH_WAS)) return { ...s, input: { ...s.input, text: text.replace(DISH_WAS, DISH_NOW) } };
    if (after && s.piece === "telegram-bot" && text.includes(after) && !text.includes("['fmt']['vsSchedule']")) return { ...s, input: { ...s.input, text: text.replace(after, `${after}{{step_2['fmt']['vsSchedule']}}`) } };
    return s;
  });
}

/** A flow whose Google Sheets steps have no sheet (made before the sheets were connected) gets them now. */
async function withSheets(f: FlowRow): Promise<FlowRow> {
  const fill = async (def?: FlowDefinition) => {
    if (!def) return def;
    const steps = toSteps(def);
    // Only once a Timesheets sheet is connected: until then the old step keeps the scheduled runs working.
    const upgraded = await fillSheetConnections(upgrade(f.state?.skillId, steps));
    const ready = upgraded.every((s, i) => s.piece === steps[i].piece || !!s.input.auth);
    const filled = ready ? upgraded : await fillSheetConnections(upgrade(f.state?.skillId, steps, false));
    return JSON.stringify(filled) !== JSON.stringify(steps) ? fromSteps(filled) : def;
  };
  // Payout reconciliation was a three-step AI summary until 2026-12-17: one never published or changed becomes the matching flow.
  const old = toSteps(f.definition);
  if (f.state?.skillId === "payouts" && !f.state.published && old.length === 3 && old[1].op === "agent" && String(old[1].input.instructions ?? "").startsWith("Reconcile last week's delivery-app money"))
    return db.update<FlowRow>("mc_flows", f.id, { definition: fromSteps(TEMPLATES.find((t) => t.skillId === "payouts")!.steps) });
  // It gained the Payout check dashboard on 2026-12-18: a matching flow without it gets the step, published or not.
  if (f.state?.skillId === "payouts") {
    const withDash = (def?: FlowDefinition) => {
      const s = def && toSteps(def);
      if (!s || !s.some((x) => x.op === "match_orders")) return def;
      const [dash, message] = [s.findIndex((x) => x.op === "update_dashboard"), s.findIndex((x) => x.op === "send_message")];
      // Since 2026-12-31 the dashboard comes before the message, so it's updated even when the message can't be sent.
      if (dash === 5 && message === 4 && s.length === 6) return fromSteps([...s.slice(0, 4), s[5], s[4]]);
      if (dash >= 0) return def;
      const name = s.some((x) => x.name === PAYOUT_DASHBOARD_STEP.name) ? `step_${s.length + 1}` : PAYOUT_DASHBOARD_STEP.name;
      return fromSteps([...s, { ...PAYOUT_DASHBOARD_STEP, name }]);
    };
    const [d, p] = [withDash(f.definition), withDash(f.state.published)];
    if (d !== f.definition || p !== f.state.published) return db.update<FlowRow>("mc_flows", f.id, { definition: d, state: { ...f.state, published: p } });
  }
  const definition = await fill(f.definition);
  const published = await fill(f.state?.published);
  // Auto ordering became the Inventory agent (2026-12-11, the owner's call): its new name, and its sending steps
  // approved as the template has them, like a newly installed agent.
  const renamed = f.state?.skillId === "auto-ordering" && f.name === "Auto ordering";
  // The sheet nodes (2026-12-11) are approved as the template has them too, so the live agent doesn't wait on them.
  const weekAdded = f.state?.skillId === "auto-ordering" && !!f.state?.published && !toSteps(f.state.published).some((s) => s.op === "ask_stock_list");
  if (definition === f.definition && published === f.state?.published && !renamed) return f;
  const swapped = (renamed || weekAdded) && published;
  const approved = f.state?.skillId === "chargebacks" && f.state.approved && f.state.published && published ? keepApproved(f.state.approved, f.state.published, published) : undefined;
  return db.update<FlowRow>("mc_flows", f.id, { definition, ...(renamed && { name: "Inventory agent" }), state: { ...f.state, published, ...(approved && { approved }), ...(swapped && { approved: approvalsFor(published) }) } });
}

/** A ready-made agent's steps for the current org. They're written for the demo, so elsewhere its name and outlet go. */
export function templateSteps(steps: Step[]): Step[] {
  if (isDemoOrg()) return steps;
  const fit = (v: unknown): unknown =>
    typeof v === "string" ? v.replaceAll(DEMO_ORG.name, restaurantName()) : Array.isArray(v) ? v.map(fit) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "outlet" && x === "Hyde Park" ? "" : fit(x)])) : v;
  return fit(steps) as Step[];
}

/** The ready-made agents this restaurant can start from (lib/moncafe/customer). */
export const templatesHere = (): Template[] => (isDemoOrg() ? TEMPLATES : customerTemplates());
/** One's steps, ready to save here. */
export async function startingSteps(t: Template): Promise<Step[]> {
  if (isDemoOrg()) return templateSteps(t.steps);
  const steps = structuredClone(t.steps);
  if (!(await sendblueNumber())) return steps;
  const [bot] = await db.select<{ id: string }>("mc_connections", { select: "id", piece: "eq.telegram-bot", limit: "1" });
  return bot ? steps : byText(steps);
}

const asks = ((globalThis as unknown as { __moncafeSkillAsks?: Map<string, Promise<FlowRow | null>> }).__moncafeSkillAsks ??= new Map());

/**
 * The agent's flow, created on first ask. Null when the agent has no template (not a live flow yet).
 * Asks made at the same time share one answer, so a page that asks twice can't create two flows.
 */
export function skillFlow(skill: string): Promise<FlowRow | null> {
  const key = `${currentOrg().id}|${skill}`;
  const asked = asks.get(key);
  if (asked) return asked;
  const ask = findOrCreate(skill).finally(() => asks.delete(key));
  asks.set(key, ask);
  return ask;
}

async function findOrCreate(skill: string): Promise<FlowRow | null> {
  const existing = (await db.select<FlowRow>("mc_flows", { order: "created_at.asc" })).find((f) => f.state?.skillId === skill);
  if (existing) return isDemoOrg() ? withSheets(existing) : existing;
  // A customer has the agents KoreFi switched on for them (switchOn). Opening another's address doesn't add it.
  const t = isDemoOrg() ? TEMPLATES.find((x) => x.skillId === skill) : undefined;
  if (!t) return null;
  const definition = fromSteps(await fillSheetConnections(templateSteps(t.steps)));
  const now = new Date().toISOString();
  // A draft agent (one needing data KoreFi doesn't have yet) starts off, for the owner to look over and publish.
  if (t.draft) return db.insert<FlowRow>("mc_flows", { name: t.name, enabled: false, definition, state: { skillId: skill } });
  return db.insert<FlowRow>("mc_flows", { name: t.name, enabled: true, definition, state: { skillId: skill, published: definition, publishedAt: now, lastScheduledAt: Date.now(), approved: approvalsFor(definition) } });
}

/** Switches one of KoreFi's agents on for the current customer (lib/moncafe/customer CUSTOMER_AGENTS). Already there: left as it is. */
export async function switchOn(skill: string): Promise<FlowRow> {
  const t = isDemoOrg() ? undefined : customerAgent(skill);
  if (!t) throw new Error(`There's no “${skill}” agent for ${restaurantName()}.`);
  const has = (await db.select<FlowRow>("mc_flows", { order: "created_at.asc" })).find((f) => f.state?.skillId === skill);
  if (has) return has;
  const definition = fromSteps(structuredClone(t.steps));
  return db.insert<FlowRow>("mc_flows", { name: t.name, enabled: true, definition, state: { skillId: skill, published: definition, publishedAt: new Date().toISOString(), lastScheduledAt: Date.now(), approved: approvalsFor(definition) } });
}

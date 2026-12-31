// The Mon' Cafe flow engine: walks a flow's linked list (trigger → step_1 → …), fills each step's input from
// earlier outputs ({{…}} references, as in Activepieces), runs the piece, and records the run in Supabase.
// Server only.

import { apiFetch } from "./apiCalls";
import { newInsights, type Insight } from "./insights";
import { db } from "./db";
import { ask, transcribe } from "./ai";
import { runAgent } from "./agent";
import { chargebackReport, periodOf } from "./data";
import { salesFor } from "./uploadedSales";
import { hasDemoData, isDemoOrg, messagesPlace } from "./org";
import { storePayouts } from "./storePayouts";
import { dailyAlerts, weeklyErrors, weeklyPayouts, weeklyPromos } from "../storeReports";
import { publicRequest } from "./website";
import { downloadFile, escapeHtml, sendChatAction, sendMessage, type TgMessage } from "./telegram";
import { fetchSheetRows, yesterdayVsLastWeek } from "./sheets";
import { buildPnl } from "./pnl";
import { appPayouts, payoutCheck, posOrders } from "./payouts";
import { getKnowledge, withKnowledge } from "./knowledge";
import { getCosts } from "./costs";
import { buildSchedule, parseHistory, type Schedule, type StaffRecord } from "./schedule";
import { orderingNow, orderingWaitOver, readStore, saveSchedule } from "./invites";
import { fileKindOf, ORDERING_STEPS, type Source } from "./ordering";
import { INVENTORY_STEPS } from "./inventory";
import { readFile } from "./files";
import { placeCall, whatsappConfigured } from "./twilio";
import { sendblueNumber, sendbluePhone } from "./sendblue";
import { sendToPhone } from "./phone";
import { toWhatsApp } from "./whatsapp";
import { forecastFrom, getTimesheets, leakageFrom, payrollFrom, watchOvertime } from "./labor";
import { DAY, isoDay, lastWeekMonday } from "../time";
import { askOver, askResult, sendAsk, type AskOut } from "./approvals";
import { accessOf } from "../access";
import { APPROVER_KEY, APPROVER_MINUTES, checkWords, onlyIf, passes, toSteps, withoutOnlyIf, type FlowAction, type FlowDefinition, type FlowView, type RunView, type Step, type StepGate, type StepRun } from "../pieces";
import { ancestors, dependsOn } from "../graph";

export type ConnectionRow = { id: string; org: string; piece: string; name: string; secret: string; meta: Record<string, unknown>; created_at: string };
export type FlowRow = FlowView & { org: string };

// ───────── {{ references }} ─────────

const EXPR = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** trigger['message']['chat']['id'] · step_1.text · step_2['items'][0] → a value from the run's outputs. */
function lookup(path: string, ctx: Record<string, unknown>): unknown {
  const m = /^([A-Za-z_]\w*)(.*)$/.exec(path.trim());
  if (!m) throw new Error(`Can't read {{${path}}}`);
  let v: unknown = ctx[m[1]];
  if (!(m[1] in ctx)) throw new Error(`{{${path}}} points at "${m[1]}", which hasn't run before this step`);
  const rest = m[2];
  const acc = /\[\s*'([^']*)'\s*\]|\[\s*"([^"]*)"\s*\]|\[\s*(\d+)\s*\]|\.([A-Za-z_]\w*)/g;
  let a: RegExpExecArray | null;
  let used = 0;
  while ((a = acc.exec(rest))) {
    if (a.index !== used) break;
    used = acc.lastIndex;
    const k = a[1] ?? a[2] ?? a[3] ?? a[4];
    v = v == null ? undefined : (v as Record<string, unknown>)[k];
  }
  if (used !== rest.length) throw new Error(`Can't read {{${path}}}`);
  return v;
}

/** What came back, as data when it is JSON. */
const asJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v, null, 2));

/** A value that is exactly one {{ref}} keeps its type (an object stays an object); refs inside text become text. */
export function resolve(value: unknown, ctx: Record<string, unknown>, escape?: (s: string) => string): unknown {
  if (typeof value === "string") {
    const whole = /^\{\{\s*([^{}]+?)\s*\}\}$/.exec(value);
    if (whole && !escape) return lookup(whole[1], ctx);
    // `escape`: inserted values are escaped (an HTML message keeps its own tags, while "79th & Cicero" becomes safe).
    return value.replace(EXPR, (_, p: string) => (escape ? escape(asText(lookup(p, ctx))) : asText(lookup(p, ctx))));
  }
  if (Array.isArray(value)) return value.map((v) => resolve(v, ctx));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, ctx)]));
  return value;
}

// ───────── Connections ─────────

export async function telegramConnection(id: unknown): Promise<ConnectionRow> {
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: "eq.telegram-bot", order: "created_at.desc" });
  const c = (typeof id === "string" && id && rows.find((r) => r.id === id)) || rows[0];
  if (!c) throw new Error(`No Telegram bot is connected. Connect one in ${messagesPlace()}.`);
  return c;
}

/** Each agent reads its own sheet, so no falling back to another one: blank only works while there's a single sheet. */
/** When a sheet was last read and how many rows it had: Integrations → Google Sheets shows it. Never fails a run. */
export async function noteSheetRead(id: string, rows: number) {
  try {
    const c = await db.one<ConnectionRow>("mc_connections", id);
    if (c) await db.update<ConnectionRow>("mc_connections", id, { meta: { ...c.meta, lastRead: { at: new Date().toISOString(), rows } } });
  } catch {}
}

async function googleSheetConnection(id: unknown): Promise<ConnectionRow> {
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: "eq.google-sheets", order: "created_at.desc" });
  if (!rows.length) throw new Error(`No Google Sheet is connected. Connect one in ${hasDemoData() ? "Integrations → Google Sheets" : "this step's settings"}.`);
  if (typeof id === "string" && id) {
    const c = rows.find((r) => r.id === id);
    if (!c) throw new Error("This step's sheet was disconnected. Pick another sheet in the step.");
    return c;
  }
  if (rows.length > 1) throw new Error("Pick which sheet this step reads (Connection).");
  return rows[0];
}

/**
 * A template's Google Sheets steps come without a sheet (ids differ per install). Pick the connected sheet whose
 * name fits the step: a Toast step takes "Toast…" / "POS…", a delivery step "3PD…" / "Delivery…" / an app's name,
 * a staff step "Staff…" / "Team…".
 */
export async function fillSheetConnections(steps: Step[]): Promise<Step[]> {
  if (!steps.some((s) => s.piece === "google-sheets" && !s.input.auth)) return steps;
  const sheets = await db.select<ConnectionRow>("mc_connections", { piece: "eq.google-sheets", order: "created_at.asc" });
  const find = (re: RegExp) => sheets.find((c) => re.test(c.name))?.id ?? "";
  return steps.map((s) =>
    s.piece !== "google-sheets" || s.input.auth ? s : { ...s, input: { ...s.input, auth: /clock|timesheet/i.test(s.displayName) ? find(/timesheet|clock.?in/i) : /payroll/i.test(s.displayName) ? find(/payroll|\bpay\b/i) : /toast/i.test(s.displayName) ? find(/to+a?st|\bpos\b|in.?store/i) : /deliver/i.test(s.displayName) ? find(/3pd|deliver|door ?dash|uber|grub/i) : /past shifts/i.test(s.displayName) ? find(/past shifts|shift history/i) : /staff/i.test(s.displayName) ? find(/staff|team|employee/i) : "" } },
  );
}

/**
 * What an Auto ordering data step reads. Source "Ask me for a file": the file the owner last sent (server/files).
 * Google Drive: the step's sheet, else the connected sheet named for it ("Shifts", "Order list").
 */
async function sourceOf(key: string, input: Record<string, unknown>): Promise<Source> {
  const kind = fileKindOf(key, input);
  if (kind) return { file: await readFile(kind) };
  return { rows: await driveRows(input, key) };
}

async function driveRows(input: Record<string, unknown>, key: string): Promise<Record<string, unknown>[] | undefined> {
  // A staff list from "the app's API" reads the connected Staff sheet as its stand-in.
  const staff = key === "scheduling/get_staff";
  if (input.source !== "drive" && !(staff && (input.source === "api" || !input.source))) return undefined;
  const sheets = await db.select<ConnectionRow>("mc_connections", { piece: "eq.google-sheets", order: "created_at.asc" });
  const want = staff ? /staff|team|employee/i : key === "scheduling/get_shifts" ? /^(?!.*past).*shifts?\b/i : /order.?list|stock|inventory/i;
  const c = (typeof input.auth === "string" && input.auth && sheets.find((x) => x.id === input.auth)) || sheets.find((x) => want.test(x.name));
  if (!c) return undefined;
  const rows = await fetchSheetRows(asText(c.meta.sheetUrl), asText(input.sheet_name) || undefined);
  await noteSheetRead(c.id, rows.length);
  return rows;
}

// ───────── Pieces ─────────

async function runAction(piece: string, op: string, input: Record<string, unknown>, flowId?: string): Promise<unknown> {
  const key = `${piece}/${op}`;
  switch (key) {
    case "korefi/update_dashboard": {
      // Keeps a KoreFi dashboard pinned in the sidebar with this run's summary on top (read by AgentsProvider).
      if (!flowId) throw new Error("This step needs a saved flow.");
      const f = await db.one<FlowRow>("mc_flows", flowId);
      if (!f) throw new Error("Flow not found.");
      const dashboard = { id: `dash-${String(input.dashboard || "chargebacks")}`, pinned: String(input.pin ?? "yes") !== "no", note: asText(input.note).trim(), weeks: Number(input.weeks) || 13, updatedAt: new Date().toISOString() };
      // Figures the dashboard draws (the Daily P&L shows the run's own numbers); the chargebacks one computes its own.
      let data = input.data && typeof input.data === "object" ? input.data : undefined;
      // The staff schedule is kept with its invites, which change it as staff reply (server/invites).
      if (input.dashboard === "schedule") {
        if (!data || !("weekStart" in data)) throw new Error("The Staff schedule dashboard needs the Build Schedule step's output in Figures.");
        await saveSchedule({ ...(data as Schedule), insights: Array.isArray(input.insights) ? (input.insights as Insight[]) : undefined });
        data = undefined;
      }
      await db.update("mc_flows", flowId, { state: { ...f.state, dashboard: { ...dashboard, ...(data ? { data } : {}) } } });
      return { ...dashboard, url: `/dashboard?id=${dashboard.id}` };
    }
    case "korefi/build_pnl":
      return buildPnl(input.toast, input.delivery, {
        foodPct: Number(input.food_pct ?? 30) || 0,
        staff: input.staff_mode === "month" ? { mode: "month", value: Number(input.staff_month) || 0 } : { mode: "pct", value: Number(input.staff_pct ?? 30) || 0 },
      });
    case "korefi/build_schedule": {
      const week = input.week === "this" ? "this" : "next";
      const [knowledge, costs, store] = await Promise.all([getKnowledge(), getCosts(), readStore()]);
      const records = input.records && typeof input.records === "object" ? (input.records as Record<string, StaffRecord>) : undefined;
      return buildSchedule(input.staff, knowledge, costs, { week, records, timeOff: store.dayOffs.filter((o) => o.state === "yes"), before: Object.values(store.weeks).filter((w) => w.weekStart < isoDay(lastWeekMonday() + (week === "this" ? 7 : 14) * DAY)).flatMap((w) => w.shifts) });
    }
    case "korefi/find_insights": {
      const s = input.schedule;
      if (!s || typeof s !== "object" || !("weekStart" in s)) throw new Error("This step needs the Build Schedule step's output in Schedule.");
      return newInsights(s as Schedule);
    }
    case "korefi/get_chargebacks":
      return chargebackReport(periodOf(input, "last_week"));
    case "korefi/get_store_payouts":
    case "korefi/get_store_errors":
    case "korefi/get_store_promos":
    case "korefi/get_store_alerts": {
      const data = isDemoOrg() ? null : await storePayouts();
      if (!data) throw new Error("There are no delivery payout reports yet.");
      if (op === "get_store_errors") return weeklyErrors(data);
      if (op === "get_store_promos") return weeklyPromos(data);
      return op === "get_store_alerts" ? dailyAlerts(data) : weeklyPayouts(data);
    }
    case "korefi/get_app_payouts":
      return appPayouts();
    case "korefi/get_pos_orders":
      return posOrders();
    case "korefi/match_orders": {
      const [a, p] = [input.apps, input.pos].map((v) => (v && typeof v === "object" && "week" in v ? String(v.week) : ""));
      if (!a || !p) throw new Error("This step needs Get App Payouts' and Get POS Orders' output.");
      if (a !== p) throw new Error("The app payouts and the POS orders are from different weeks.");
      return payoutCheck(new Date(), a);
    }
    case "korefi/get_timesheets":
      return getTimesheets(Math.min(8, Math.max(1, Number(input.weeks) || 4)));
    case "korefi/find_leakage":
      return leakageFrom(input.timesheets);
    case "korefi/forecast_labor":
      return forecastFrom(input.timesheets);
    case "korefi/watch_overtime":
      return watchOvertime(input.timesheets);
    case "korefi/check_payroll":
      return payrollFrom(input.timesheets, input.payroll);
    case "korefi/get_sales":
      return salesFor(periodOf(input, "yesterday"));
    case "ai/ask": {
      const prompt = asText(input.prompt);
      if (!prompt.trim()) throw new Error("The prompt is empty.");
      return ask({ prompt, instructions: await withKnowledge(asText(input.instructions)), model: asText(input.model) || undefined });
    }
    case "ai/agent": {
      const instructions = asText(input.instructions);
      if (!instructions.trim()) throw new Error("Tell the agent what to do.");
      return runAgent({ instructions, data: asText(input.data) || undefined, toolset: asText(input.tools) || "all", model: asText(input.model) || undefined });
    }
    case "telegram-bot/read_message": {
      // Text as it is; a voice note (or audio file) is downloaded and transcribed by Gemini.
      const m = (input.message ?? {}) as Partial<TgMessage> & { sample?: boolean };
      const c = await telegramConnection(input.auth);
      if (m.chat?.id) void sendChatAction(c.secret, m.chat.id, "typing");
      const media = m.voice ?? m.audio;
      if (media && m.transcript) return { kind: "voice", text: m.transcript, duration: media.duration, heard: `🎙 “${m.transcript}”\n\n` };
      if (!media) {
        const text = (m.text ?? m.caption ?? "").trim();
        if (!text) throw new Error("The message has no text or voice.");
        return { kind: "text", text, heard: "" };
      }
      const file = await downloadFile(c.secret, media.file_id);
      const mime = media.mime_type || (file.path.endsWith(".oga") || file.path.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg");
      const text = await transcribe(file.bytes, mime);
      if (!text) throw new Error("Couldn't hear any words in that voice message.");
      return { kind: "voice", text, duration: media.duration, heard: `🎙 “${text}”\n\n` };
    }
    case "telegram-bot/send_text_message": {
      const c = await telegramConnection(input.auth);
      const chat = asText(input.chat_id) || asText(c.meta.defaultChatId);
      if (!chat) throw new Error("No chat to send to. Pick one in this step, or set a default chat on the Telegram connection.");
      const text = asText(input.text);
      if (!text.trim()) throw new Error("The message is empty.");
      const week = asText(input.invite_week);
      const m = await sendMessage(c.secret, chat, text, (input.format ?? "html") === "html", week ? [[{ text: "Invite staff", data: `invite:${week}` }]] : undefined);
      return { message_id: m.message_id, chat_id: m.chat.id, text: m.text };
    }
    case "whatsapp/send_message": {
      if (!whatsappConfigured() && !(await sendblueNumber())) throw new Error(hasDemoData() ? "Add the TWILIO_ or SENDBLUE_ settings to .env.local to message phones." : "Sendblue isn't connected. Connect it in Setup, under Messages.");
      const to = asText(input.to).trim() || "manager";
      const store = await readStore();
      const phone = to.toLowerCase() === "manager" ? (store.wa?.manager ?? (await sendbluePhone())) : Number(to.replace(/\D/g, "")) || undefined;
      if (!phone) throw new Error(to.toLowerCase() === "manager" ? "No manager on a phone yet. From the manager's phone, write “manager” to the KoreFi WhatsApp or Sendblue number." : "Write the number with its country code, like 13125550183.");
      const text = asText(input.text);
      if (!text.trim()) throw new Error("The message is empty.");
      const body = `${toWhatsApp(text)}${asText(input.invite_week) ? "\n\nReply *invite* to send staff their shifts." : ""}`;
      await sendToPhone(store)(phone, body);
      return { to: phone, text: body };
    }
    case "phone/call": {
      // A list of people (Wait for Replies' no-replies): a real call to each (Twilio Voice). Anything else stays the
      // old dummy, so the first Schedule agent's step still runs without dialling.
      if (Array.isArray(input.to)) {
        const people = input.to as { name: string; phone?: string }[];
        if (!people.length) return { called: [], text: "Not needed: everyone replied" };
        const called: { name: string; to?: string; status: string }[] = [];
        for (const p of people) {
          const say = asText(input.script).replace(/\{name\}/g, String(p.name).split(" ")[0]);
          try {
            called.push({ name: p.name, ...(await placeCall(p.phone, say)) });
          } catch (e) {
            called.push({ name: p.name, status: e instanceof Error ? e.message : String(e) });
          }
        }
        if (called.every((c) => !c.to)) throw new Error(called[0].status);
        return { called, text: `📞 Called ${called.filter((c) => c.to).map((c) => c.name).join(", ")}` };
      }
      return { to: asText(input.to), said: asText(input.script), text: `📞 Call to ${asText(input.to) || "them"}:\n“${asText(input.script)}”` };
    }
    case "google-sheets/get_rows": {
      const c = await googleSheetConnection(input.auth);
      const rows = await fetchSheetRows(asText(c.meta.sheetUrl), asText(input.sheet_name) || undefined);
      await noteSheetRead(c.id, rows.length);
      if (asText(input.days) === "yesterday_vs_last_week") {
        const r = yesterdayVsLastWeek(rows, asText(input.date_column) || "Date");
        return { ...r, count: r.rows.length };
      }
      return { rows, count: rows.length };
    }
    case "google-sheets/get_staff_records": {
      // Each person's record, not the thousands of rows: runs keep every step's output.
      const c = await googleSheetConnection(input.auth);
      const rows = await fetchSheetRows(asText(c.meta.sheetUrl), asText(input.sheet_name) || undefined);
      await noteSheetRead(c.id, rows.length);
      return { people: parseHistory(rows), count: rows.length };
    }
    case "http/send_request": {
      const method = asText(input.method) || "GET";
      // A customer's address may only lead to the public internet, never to anything beside this server.
      if (!hasDemoData()) {
        const r = await publicRequest(asText(input.url), method, method === "GET" ? undefined : asText(input.body) || undefined);
        return { status: r.status, body: asJson(r.text) };
      }
      const res = await apiFetch({ service: "web", op: hostOf(asText(input.url)), readError: false }, asText(input.url), { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : asText(input.body) || undefined });
      const raw = await res.text();
      return { status: res.status, body: asJson(raw) };
    }
    default:
      throw new Error(`Unknown step "${key}".`);
  }
}

// ───────── Run a flow ─────────

/** "settings": the owner changed a setting the flow uses (the Daily P&L's costs), so it runs again with it. */
export type TriggerKind = "manual" | "schedule" | "telegram" | "settings" | "file" | "threshold" | "webhook";

/** Sample trigger output for a manual run, so a Telegram-triggered flow can be tested from the editor. */
/** The site a web request goes to, for the API monitor: the rest of the address may hold a key. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "Not a web address";
  }
}

function sampleTrigger(def: FlowDefinition, chatId?: unknown) {
  const s = def.trigger.settings;
  if (s.pieceName === "telegram-bot") return { message: { message_id: 0, date: Math.floor(Date.now() / 1000), text: "How did we do yesterday?", chat: { id: chatId ?? 0, type: "private" }, from: { first_name: "Test" } }, sample: true };
  return { firedAt: new Date().toISOString() };
}

/**
 * Runs the steps, each as soon as everything it uses is ready: steps that don't need each other (two sheet reads;
 * a dashboard and a Telegram message) run at the same time (graph.ts). `upTo` runs only that step and what it needs
 * (Test Step / a node's Run). Retry on Failure tries 4 more times; Continue on Failure lets later steps run with
 * { error } as its output. A failed step skips only the steps that depend on it; other branches still finish.
 */
async function execute(def: FlowDefinition, triggerOut: unknown, upTo?: string, flowId?: string, before: StepRun[] = []) {
  const list = toSteps(def);
  const deps = dependsOn(list);
  const depsOf = new Map(list.map((s, i) => [s.name, deps[i]]));
  const order = new Map(list.map((s, i) => [s.name, i]));
  const actions: FlowAction[] = [];
  for (let a = def.trigger.nextAction; a; a = a.nextAction) actions.push(a);

  const results = new Map<string, StepRun>([["trigger", { name: "trigger", title: def.trigger.displayName, status: "succeeded", output: triggerOut, ms: 0 }]]);
  const ctx: Record<string, unknown> = { trigger: triggerOut };
  const state = new Map<string, "done" | "failed" | "skipped">([["trigger", "done"]]);
  // Resuming a paused run: what already ran stays as it was; the waiting node is looked at again.
  for (const r of before) {
    if (r.name === "trigger" || r.status === "waiting") continue;
    results.set(r.name, r);
    if (r.status === "succeeded") ctx[r.name] = r.output;
    state.set(r.name, r.status === "succeeded" ? "done" : r.status === "skipped" ? "skipped" : "failed");
  }
  const waited = new Map(before.filter((r) => r.status === "waiting").map((r) => [r.name, r.since ?? Date.now()]));
  // What a waiting step had when it paused (Ask a manager: the question it sent, and any answer tapped since).
  const waitedOut = new Map(before.filter((r) => r.status === "waiting").map((r) => [r.name, r.output]));
  // A sending step's approver: the question asked and any answer (kept on the step's entry while it waits).
  const gates = new Map(before.filter((r) => r.status === "waiting" && r.gate).map((r) => [r.name, r.gate!]));
  let error: string | null = null;
  let paused = false;
  const done = () => ({ steps: [...results.values()].sort((x, y) => (order.get(x.name) ?? 0) - (order.get(y.name) ?? 0)), ctx, error, paused });
  if (upTo === "trigger") return done();

  const wanted = upTo ? new Set([...ancestors(upTo, list, deps), upTo]) : null;
  let pending = actions.filter((a) => (!wanted || wanted.has(a.name)) && !state.has(a.name));

  const runOne = async (a: FlowAction) => {
    const gate: { v?: StepGate } = {};
    await runStep(a, gate);
    // Whatever the step did after its approver said Send, its entry keeps who approved it.
    const r = results.get(a.name);
    if (r && gate.v) r.gate = gate.v;
  };
  const runStep = async (a: FlowAction, gate: { v?: StepGate }) => {
    const t0 = Date.now();
    const eh = a.settings.errorHandlingOptions;
    const tries = eh?.retryOnFailure.value ? 5 : 1;
    let input: Record<string, unknown> = {};
    let attempts = 0;
    let lastErr: unknown;
    for (; attempts < tries; attempts++) {
      try {
        input = resolve(a.settings.input, ctx) as Record<string, unknown>;
        // "Only run this step if…": a check that fails skips the step and every step that depends on it.
        const cond = onlyIf(input);
        input = withoutOnlyIf(input);
        const approver = typeof input[APPROVER_KEY] === "string" ? String(input[APPROVER_KEY]).trim() : "";
        delete input[APPROVER_KEY];
        if (cond && !passes(cond)) {
          const seen = cond.value == null || cond.value === "" ? "empty" : `“${typeof cond.value === "object" ? JSON.stringify(cond.value).slice(0, 60) : String(cond.value)}”`;
          results.set(a.name, { name: a.name, title: a.displayName, status: "skipped", ms: Date.now() - t0, note: `Only runs if the value ${checkWords(cond)}; it was ${seen}.` });
          state.set(a.name, "skipped");
          return;
        }
        // A formatted Telegram message: fill its text with escaped values so the template's own <b>/<i> survive.
        if (a.settings.actionName === "send_text_message" && (a.settings.input.format ?? "html") === "html") input.text = resolve(a.settings.input.text, ctx, escapeHtml);
        const key = `${a.settings.pieceName}/${a.settings.actionName}`;
        // Ask first: a sending step with an approver asks them (Send / Skip) before it reaches anyone, and waits.
        const sends = accessOf({ piece: a.settings.pieceName, op: a.settings.actionName, input: a.settings.input }).sends;
        if (approver && sends && key !== "approval/ask") {
          const since = waited.get(a.name) ?? Date.now();
          const g = gates.get(a.name) ?? (await askToSend(a, input, approver, sends));
          gate.v = g;
          if (!askOver(g, { minutes: APPROVER_MINUTES }, since)) {
            results.set(a.name, { name: a.name, title: a.displayName, status: "waiting", input: redact(input), output: { gateWait: true, fmt: { counts: `Waiting for ${g.to} to approve` } }, ms: Date.now() - t0, since, gate: g });
            paused = true;
            return;
          }
          if (g.answer !== "Send") {
            results.set(a.name, { name: a.name, title: a.displayName, status: "skipped", ms: Date.now() - t0, gate: g, note: g.answer ? `${g.by ?? g.to} chose ${g.answer}, so it wasn't sent.` : `${g.to} didn't answer in ${APPROVER_MINUTES / 60} hours, so it wasn't sent.` });
            state.set(a.name, "skipped");
            return;
          }
          // Approved: from here the step runs as usual (it may still wait on people itself, timed from now).
          if ((waitedOut.get(a.name) as { gateWait?: boolean } | undefined)?.gateWait) waited.delete(a.name);
        }
        // Ask a manager: the first time it sends the question; after that it waits for the tap (or the time limit).
        if (key === "approval/ask") {
          const since = waited.get(a.name) ?? Date.now();
          const out = (waitedOut.get(a.name) as AskOut | undefined) ?? (await sendAsk(input));
          if (!askOver(out, input, since)) {
            results.set(a.name, { name: a.name, title: a.displayName, status: "waiting", input: redact(input), output: out, ms: Date.now() - t0, since });
            paused = true;
            return;
          }
          const output = askResult(out, input);
          ctx[a.name] = output;
          results.set(a.name, { name: a.name, title: a.displayName, status: "succeeded", input: redact(input), output, ms: Date.now() - t0, attempts: attempts + 1 });
          state.set(a.name, "done");
          return;
        }
        // The Auto ordering and Inventory agent nodes (server/ordering, server/inventory). A wait node that isn't done pauses the run here, as an
        // Activepieces waitpoint does; the clock looks at it again (resumeRun) and the run carries on from it.
        if (ORDERING_STEPS.includes(key) || INVENTORY_STEPS.includes(key)) {
          const since = waited.get(a.name) ?? Date.now();
          const r = await orderingNow(key, input, { since, first: !waited.has(a.name) }, await sourceOf(key, input));
          if (!r.done) {
            results.set(a.name, { name: a.name, title: a.displayName, status: "waiting", input: redact(input), output: r.output, ms: Date.now() - t0, since });
            paused = true;
            return;
          }
          ctx[a.name] = r.output;
          results.set(a.name, { name: a.name, title: a.displayName, status: "succeeded", input: redact(input), output: r.output, ms: Date.now() - t0, attempts: attempts + 1 });
          state.set(a.name, "done");
          return;
        }
        const output = await runAction(a.settings.pieceName, a.settings.actionName, input, flowId);
        ctx[a.name] = output;
        results.set(a.name, { name: a.name, title: a.displayName, status: "succeeded", input: redact(input), output, ms: Date.now() - t0, attempts: attempts + 1 });
        state.set(a.name, "done");
        return;
      } catch (e) {
        lastErr = e;
        if (attempts + 1 < tries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempts));
      }
    }
    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    results.set(a.name, { name: a.name, title: a.displayName, status: "failed", input: redact(input), error: msg, ms: Date.now() - t0, attempts });
    if (eh?.continueOnFailure.value) {
      ctx[a.name] = { error: msg };
      state.set(a.name, "done");
    } else {
      state.set(a.name, "failed");
      error ??= `${a.displayName}: ${msg}`;
    }
  };

  while (pending.length) {
    const ready = pending.filter((a) => (depsOf.get(a.name) ?? []).every((d) => state.has(d)));
    if (!ready.length) break; // can't happen: dependencies are always earlier steps
    await Promise.all(
      ready.map(async (a) => {
        if ((depsOf.get(a.name) ?? []).some((d) => state.get(d) !== "done")) {
          results.set(a.name, { name: a.name, title: a.displayName, status: "skipped", ms: 0 });
          state.set(a.name, "skipped");
          return;
        }
        await runOne(a);
      }),
    );
    pending = pending.filter((a) => !ready.includes(a));
  }
  return done();
}

async function triggerSample(def: FlowDefinition) {
  const s = def.trigger.settings;
  // The newer triggers (server/events) test with what's there now: the last file, today's figure, an example request.
  if (s.pieceName === "korefi" && s.triggerName === "new_file") {
    const kind = s.input.kind === "staff" || s.input.kind === "shifts" || s.input.kind === "order-list" ? s.input.kind : "staff";
    const f = await readFile(kind);
    return { file: f ? { kind: f.kind, name: f.name, from: f.from, at: new Date(f.at).toISOString(), rows: f.rows.length } : { kind, name: "(no file yet)", rows: 0 }, rows: f?.rows.slice(0, 500) ?? [], summary: f ? "The last file sent (a test run)" : "No file has been sent yet", sample: true };
  }
  if (s.pieceName === "korefi" && s.triggerName === "threshold") {
    const { measure, METRICS } = await import("./events");
    const m = await measure(String(s.input.metric));
    return { metric: s.input.metric, label: METRICS[s.input.metric as keyof typeof METRICS]?.label, value: m.value, text: m.text, line: Number(s.input.value), check: s.input.check, ...m.detail, sample: true };
  }
  if (s.pieceName === "http" && s.triggerName === "webhook") return { body: { example: "What the other system sends shows here" }, query: {}, receivedAt: new Date().toISOString(), sample: true };
  let chatId: unknown;
  if (def.trigger.settings.pieceName === "telegram-bot") chatId = (await telegramConnection(def.trigger.settings.input.auth).catch(() => null))?.meta.defaultChatId;
  return sampleTrigger(def, chatId);
}

/**
 * A recorded run. Schedules and Telegram run the published version; a manual run ("Test Flow") runs the draft.
 */
export function runFlow(flow: FlowRow, kind: TriggerKind, payload?: unknown): Promise<RunView> {
  const p = startRun(flow, kind, payload);
  // Kept until it ends, so a hosted tick (/api/moncafe/cron) can wait for the runs it started (runsSettled).
  inflight.add(p);
  void p.catch(() => {}).finally(() => inflight.delete(p));
  return p;
}

async function startRun(flow: FlowRow, kind: TriggerKind, payload?: unknown): Promise<RunView> {
  const def = kind === "manual" ? flow.definition : (flow.state?.published ?? flow.definition);
  const triggerOut = payload ?? (await triggerSample(def));
  const run = await db.insert<RunView>("mc_runs", { flow_id: flow.id, status: "running", trigger: kind, steps: [] });
  const r = await execute(def, triggerOut, undefined, flow.id);
  // Which version ran, on the trigger's entry: a test run runs the draft; the others the latest published version.
  const version = kind === "manual" ? ("draft" as const) : flow.state?.versions?.[0]?.n;
  if (version !== undefined) r.steps = r.steps.map((s) => (s.name === "trigger" ? { ...s, version } : s));
  return finish(run.id, flow.id, kind, r);
}

const inflight = ((globalThis as unknown as { __moncafeInflight?: Set<Promise<unknown>> }).__moncafeInflight ??= new Set());

/** Resolves when every run started so far has ended (or paused), up to `ms`. */
export async function runsSettled(ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (inflight.size && Date.now() < end) await Promise.race([Promise.allSettled([...inflight]), new Promise((r) => setTimeout(r, end - Date.now()))]);
}

async function finish(runId: string, flowId: string, kind: string, r: Awaited<ReturnType<typeof execute>>) {
  if (kind === "manual") await saveSamples(flowId, r.ctx);
  const status = r.error ? "failed" : r.paused ? "paused" : "succeeded";
  const saved = await db.update<RunView>("mc_runs", runId, { status, steps: r.steps, error: r.error, finished_at: status === "paused" ? null : new Date().toISOString() });
  if (status === "failed" && kind !== "manual") await alertFailure(flowId, kind, r.error ?? "Something went wrong");
  return saved;
}

/** At most one failure message per agent in this long, so an agent failing every 5 minutes doesn't flood the chat. */
const ALERT_EVERY = 60 * 60_000;
const KIND_WORDS: Record<string, string> = { schedule: "scheduled run", telegram: "run from a Telegram message", settings: "run after a settings change", file: "run for a new file", threshold: "run when a figure crossed its line", webhook: "run from a web request" };

/**
 * A run that started on its own and failed: the owner hears it on Telegram (their default chat), so a broken agent
 * isn't found days later. Test runs from the editor don't alert: the person is looking at them. Never throws.
 */
export async function alertFailure(flowId: string, kind: string, error: string) {
  try {
    const f = await db.one<FlowRow>("mc_flows", flowId);
    if (!f) return;
    const at = Number((f.state as { alertedAt?: number } | undefined)?.alertedAt ?? 0);
    if (Date.now() - at < ALERT_EVERY) return;
    const c = await telegramConnection("").catch(() => null);
    const chat = c?.meta.defaultChatId;
    if (!c || !chat || !(await getKnowledge()).alertOnFailure) return;
    await db.update("mc_flows", f.id, { state: { ...f.state, alertedAt: Date.now() } });
    const text = `⚠️ <b>${escapeHtml(f.name)}</b> didn't finish (${KIND_WORDS[kind] ?? "run"}).\n${escapeHtml(error.slice(0, 600))}\n\nKoreFi → ${hasDemoData() ? "Agents" : "Workflows"} → ${escapeHtml(f.name)} → Runs shows where it stopped. You won't hear about this agent again for an hour.`;
    await sendMessage(c.secret, String(chat), text, true);
  } catch (e) {
    console.warn("[moncafe] failure alert not sent:", e instanceof Error ? e.message : e);
  }
}

/** A paused run gives up after this. */
const PAUSE_LIMIT = 24 * 3_600_000;
const resuming = ((globalThis as unknown as { __moncafeResuming?: Set<string> }).__moncafeResuming ??= new Set());

/**
 * Called on every tick: each paused run whose waiting node can go on (everyone answered, the manager decided, the
 * time is up) carries on from that node, to the end or the next pause.
 */
export async function resumePausedRuns() {
  const runs = await db.select<RunView & { flow_id: string }>("mc_runs", { status: "eq.paused", order: "started_at.asc" });
  for (const run of runs) await resumeRun(run).catch((e) => console.warn("[moncafe] resume failed:", e instanceof Error ? e.message : e));
}

async function resumeRun(run: RunView & { flow_id: string }) {
  if (resuming.has(run.id)) return;
  resuming.add(run.id);
  try {
    const wait = run.steps.find((s) => s.status === "waiting");
    if (Date.parse(run.started_at) < Date.now() - PAUSE_LIMIT || !wait) {
      const error = wait ? `${wait.title}: stopped waiting after a day` : "Nothing to wait for";
      await db.update("mc_runs", run.id, { status: "failed", error, finished_at: new Date().toISOString() });
      if (run.trigger !== "manual") await alertFailure(run.flow_id, run.trigger, error);
      return;
    }
    const flow = await db.one<FlowRow>("mc_flows", run.flow_id);
    if (!flow) return;
    const def = run.trigger === "manual" ? flow.definition : (flow.state?.published ?? flow.definition);
    const action = toSteps(def).find((s) => s.name === wait.name);
    if (!action) return;
    const key = `${action.piece}/${action.op}`;
    const over = wait.gate && !wait.gate.answer ? askOver(wait.gate, { minutes: APPROVER_MINUTES }, wait.since ?? Date.now()) : key === "approval/ask" ? askOver(wait.output, wait.input, wait.since ?? Date.now()) : await orderingWaitOver(key, wait.input ?? {}, wait.since ?? Date.now());
    if (!over) return;
    const trigger = run.steps.find((s) => s.name === "trigger")?.output;
    await finish(run.id, flow.id, run.trigger, await execute(def, trigger, undefined, flow.id, run.steps));
  } finally {
    resuming.delete(run.id);
  }
}

/** Test Step: runs the draft up to one step (not recorded as a run) and keeps every output as sample data. */
export async function testStep(flow: FlowRow, def: FlowDefinition, stepName: string) {
  const { steps, ctx } = await execute(def, await triggerSample(def), stepName, flow.id);
  await saveSamples(flow.id, ctx);
  return { step: steps.find((s) => s.name === stepName) ?? steps[steps.length - 1], samples: ctx };
}

async function saveSamples(id: string, ctx: Record<string, unknown>) {
  const f = await db.one<FlowRow>("mc_flows", id);
  if (f) await db.update("mc_flows", id, { state: { ...f.state, samples: { ...(f.state?.samples ?? {}), ...ctx } } });
}

/** The approver's question: what the step is about to send, and to whom. */
async function askToSend(a: FlowAction, input: Record<string, unknown>, to: string, sends: string): Promise<StepGate> {
  const text = [input.text, input.script, input.message].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const preview = text ? `\n\n${text.replace(/<[^>]+>/g, "").trim().slice(0, 600)}` : "";
  const out = await sendAsk({ question: `Approve before it goes out: “${a.displayName}” to ${sends}.${preview}`, choices: "Send, Skip", to, auth: input.auth });
  return { askId: out.askId, chat: out.chat, to: out.to, messageId: out.messageId, question: out.question, choices: out.choices, answer: null };
}

/** Runs keep their inputs for debugging, minus anything that could be a secret. */
function redact(input: Record<string, unknown>) {
  const { auth, ...rest } = input;
  return auth ? { ...rest, auth: "(connection)" } : rest;
}

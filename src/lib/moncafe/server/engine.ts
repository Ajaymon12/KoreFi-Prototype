// The Mon' Cafe flow engine: walks a flow's linked list (trigger → step_1 → …), fills each step's input from
// earlier outputs ({{…}} references, as in Activepieces), runs the piece, and records the run in Supabase.
// Server only.

import { newInsights, type Insight } from "./insights";
import { db } from "./db";
import { ask, transcribe } from "./ai";
import { chargebackReport, periodOf, salesReport } from "./data";
import { downloadFile, escapeHtml, sendChatAction, sendMessage, type TgMessage } from "./telegram";
import { fetchSheetRows, yesterdayVsLastWeek } from "./sheets";
import { buildPnl } from "./pnl";
import { getKnowledge, withKnowledge } from "./knowledge";
import { getCosts } from "./costs";
import { buildSchedule, parseHistory, type Schedule, type StaffRecord } from "./schedule";
import { readStore, saveSchedule } from "./invites";
import { DAY, isoDay, lastWeekMonday } from "../time";
import { toSteps, type FlowAction, type FlowDefinition, type FlowView, type RunView, type Step, type StepRun } from "../pieces";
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
  const rows = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.telegram-bot", order: "created_at.desc" });
  const c = (typeof id === "string" && id && rows.find((r) => r.id === id)) || rows[0];
  if (!c) throw new Error("No Telegram bot is connected. Connect one in Integrations → Telegram.");
  return c;
}

/** Each agent reads its own sheet, so no falling back to another one: blank only works while there's a single sheet. */
async function googleSheetConnection(id: unknown): Promise<ConnectionRow> {
  const rows = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.google-sheets", order: "created_at.desc" });
  if (!rows.length) throw new Error("No Google Sheet is connected. Connect one in Integrations → Google Sheets.");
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
  const sheets = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.google-sheets", order: "created_at.asc" });
  const find = (re: RegExp) => sheets.find((c) => re.test(c.name))?.id ?? "";
  return steps.map((s) =>
    s.piece !== "google-sheets" || s.input.auth ? s : { ...s, input: { ...s.input, auth: /toast/i.test(s.displayName) ? find(/to+a?st|\bpos\b|in.?store/i) : /deliver/i.test(s.displayName) ? find(/3pd|deliver|door ?dash|uber|grub/i) : /past shifts/i.test(s.displayName) ? find(/past shifts|shift history/i) : /staff/i.test(s.displayName) ? find(/staff|team|employee/i) : "" } },
  );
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
    case "korefi/get_sales":
      return salesReport(periodOf(input, "yesterday"));
    case "ai/ask": {
      const prompt = asText(input.prompt);
      if (!prompt.trim()) throw new Error("The prompt is empty.");
      return ask({ prompt, instructions: await withKnowledge(asText(input.instructions)), model: asText(input.model) || undefined });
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
    case "google-sheets/get_rows": {
      const c = await googleSheetConnection(input.auth);
      const rows = await fetchSheetRows(asText(c.meta.sheetUrl), asText(input.sheet_name) || undefined);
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
      return { people: parseHistory(rows), count: rows.length };
    }
    case "http/send_request": {
      const method = asText(input.method) || "GET";
      const res = await fetch(asText(input.url), { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : asText(input.body) || undefined });
      const raw = await res.text();
      let body: unknown = raw;
      try {
        body = JSON.parse(raw);
      } catch {}
      return { status: res.status, body };
    }
    default:
      throw new Error(`Unknown step "${key}".`);
  }
}

// ───────── Run a flow ─────────

/** "settings": the owner changed a setting the flow uses (the Daily P&L's costs), so it runs again with it. */
export type TriggerKind = "manual" | "schedule" | "telegram" | "settings";

/** Sample trigger output for a manual run, so a Telegram-triggered flow can be tested from the editor. */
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
async function execute(def: FlowDefinition, triggerOut: unknown, upTo?: string, flowId?: string) {
  const list = toSteps(def);
  const deps = dependsOn(list);
  const depsOf = new Map(list.map((s, i) => [s.name, deps[i]]));
  const order = new Map(list.map((s, i) => [s.name, i]));
  const actions: FlowAction[] = [];
  for (let a = def.trigger.nextAction; a; a = a.nextAction) actions.push(a);

  const results = new Map<string, StepRun>([["trigger", { name: "trigger", title: def.trigger.displayName, status: "succeeded", output: triggerOut, ms: 0 }]]);
  const ctx: Record<string, unknown> = { trigger: triggerOut };
  const state = new Map<string, "done" | "failed" | "skipped">([["trigger", "done"]]);
  let error: string | null = null;
  const done = () => ({ steps: [...results.values()].sort((x, y) => (order.get(x.name) ?? 0) - (order.get(y.name) ?? 0)), ctx, error });
  if (upTo === "trigger") return done();

  const wanted = upTo ? new Set([...ancestors(upTo, list, deps), upTo]) : null;
  let pending = actions.filter((a) => !wanted || wanted.has(a.name));

  const runOne = async (a: FlowAction) => {
    const t0 = Date.now();
    const eh = a.settings.errorHandlingOptions;
    const tries = eh?.retryOnFailure.value ? 5 : 1;
    let input: Record<string, unknown> = {};
    let attempts = 0;
    let lastErr: unknown;
    for (; attempts < tries; attempts++) {
      try {
        input = resolve(a.settings.input, ctx) as Record<string, unknown>;
        // A formatted Telegram message: fill its text with escaped values so the template's own <b>/<i> survive.
        if (a.settings.actionName === "send_text_message" && (a.settings.input.format ?? "html") === "html") input.text = resolve(a.settings.input.text, ctx, escapeHtml);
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
  let chatId: unknown;
  if (def.trigger.settings.pieceName === "telegram-bot") chatId = (await telegramConnection(def.trigger.settings.input.auth).catch(() => null))?.meta.defaultChatId;
  return sampleTrigger(def, chatId);
}

/**
 * A recorded run. Schedules and Telegram run the published version; a manual run ("Test Flow") runs the draft.
 */
export async function runFlow(flow: FlowRow, kind: TriggerKind, payload?: unknown): Promise<RunView> {
  const def = kind === "manual" ? flow.definition : (flow.state?.published ?? flow.definition);
  const triggerOut = payload ?? (await triggerSample(def));
  const run = await db.insert<RunView>("mc_runs", { flow_id: flow.id, status: "running", trigger: kind, steps: [] });
  const { steps, ctx, error } = await execute(def, triggerOut, undefined, flow.id);
  if (kind === "manual") await saveSamples(flow.id, ctx);
  return db.update<RunView>("mc_runs", run.id, { status: error ? "failed" : "succeeded", steps, error, finished_at: new Date().toISOString() });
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

/** Runs keep their inputs for debugging, minus anything that could be a secret. */
function redact(input: Record<string, unknown>) {
  const { auth, ...rest } = input;
  return auth ? { ...rest, auth: "(connection)" } : rest;
}

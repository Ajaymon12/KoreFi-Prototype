// The Mon' Cafe flow engine: walks a flow's linked list (trigger → step_1 → …), fills each step's input from
// earlier outputs ({{…}} references, as in Activepieces), runs the piece, and records the run in Supabase.
// Server only.

import { db } from "./db";
import { ask, transcribe } from "./ai";
import { chargebackReport, periodOf, salesReport } from "./data";
import { downloadFile, escapeHtml, sendChatAction, sendMessage, type TgMessage } from "./telegram";
import type { FlowDefinition, FlowView, RunView, StepRun } from "../pieces";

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
      await db.update("mc_flows", flowId, { state: { ...f.state, dashboard } });
      return { ...dashboard, url: `/dashboard?id=${dashboard.id}` };
    }
    case "korefi/get_chargebacks":
      return chargebackReport(periodOf(input, "last_week"));
    case "korefi/get_sales":
      return salesReport(periodOf(input, "yesterday"));
    case "ai/ask": {
      const prompt = asText(input.prompt);
      if (!prompt.trim()) throw new Error("The prompt is empty.");
      return ask({ prompt, instructions: asText(input.instructions) || undefined, model: asText(input.model) || undefined });
    }
    case "telegram-bot/read_message": {
      // Text as it is; a voice note (or audio file) is downloaded and transcribed by Gemini.
      const m = (input.message ?? {}) as Partial<TgMessage> & { sample?: boolean };
      const c = await telegramConnection(input.auth);
      if (m.chat?.id) void sendChatAction(c.secret, m.chat.id, "typing");
      const media = m.voice ?? m.audio;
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
      const m = await sendMessage(c.secret, chat, text, (input.format ?? "html") === "html");
      return { message_id: m.message_id, chat_id: m.chat.id, text: m.text };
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

export type TriggerKind = "manual" | "schedule" | "telegram";

/** Sample trigger output for a manual run, so a Telegram-triggered flow can be tested from the editor. */
function sampleTrigger(def: FlowDefinition, chatId?: unknown) {
  const s = def.trigger.settings;
  if (s.pieceName === "telegram-bot") return { message: { message_id: 0, date: Math.floor(Date.now() / 1000), text: "How did we do yesterday?", chat: { id: chatId ?? 0, type: "private" }, from: { first_name: "Test" } }, sample: true };
  return { firedAt: new Date().toISOString() };
}

/** Runs the steps in order. `upTo` stops after that step (Test Step). Retry on Failure tries 4 more times; Continue on Failure keeps going. */
async function execute(def: FlowDefinition, triggerOut: unknown, upTo?: string, flowId?: string) {
  const steps: StepRun[] = [{ name: "trigger", title: def.trigger.displayName, status: "succeeded", output: triggerOut, ms: 0 }];
  const ctx: Record<string, unknown> = { trigger: triggerOut };
  let error: string | null = null;
  if (upTo === "trigger") return { steps, ctx, error };

  for (let a = def.trigger.nextAction; a; a = a.nextAction) {
    const t0 = Date.now();
    if (error) {
      steps.push({ name: a.name, title: a.displayName, status: "skipped", ms: 0 });
      continue;
    }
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
        steps.push({ name: a.name, title: a.displayName, status: "succeeded", input: redact(input), output, ms: Date.now() - t0, attempts: attempts + 1 });
        lastErr = undefined;
        break;
      } catch (e) {
        lastErr = e;
        if (attempts + 1 < tries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempts));
      }
    }
    if (lastErr !== undefined) {
      const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
      steps.push({ name: a.name, title: a.displayName, status: "failed", input: redact(input), error: msg, ms: Date.now() - t0, attempts });
      if (eh?.continueOnFailure.value) ctx[a.name] = { error: msg };
      else error = `${a.displayName}: ${msg}`;
    }
    if (a.name === upTo) break;
  }
  return { steps, ctx, error };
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

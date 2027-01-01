// Triggers beyond the clock and Telegram messages (builder priority #5):
//  - korefi/new_file: a staff list, shifts or order list arrives (KoreFi chat or Telegram);
//  - korefi/threshold: a figure crosses a line you set (checked every 15 minutes; fires once per crossing);
//  - http/webhook: another system calls the flow's private web address (/api/moncafe/hooks/<flow>?key=…).
// Each starts the flow's published version, like a schedule. Server only.

import { createHmac } from "node:crypto";
import { db } from "./db";
import type { FlowRow, TriggerKind } from "./engine";
import { chargebackReport, salesReport } from "./data";
import { getTimesheets, watchOvertime } from "./labor";
import { KIND_NAME, type FileKind, type StoredFile } from "./files";
import type { FlowDefinition } from "../pieces";

/**
 * Starts a run. The engine is loaded when needed, not imported at the top: engine → invites → events → engine would
 * be an import loop, and a loop of modules can leave them waiting on each other forever.
 */
const start = async (f: FlowRow, kind: TriggerKind, payload: unknown) => (await import("./engine")).runFlow(f, kind, payload);

const published = (f: FlowRow): FlowDefinition | undefined => f.state?.published ?? undefined;

async function liveWith(piece: string, op: string): Promise<FlowRow[]> {
  // Picked by the database: a flow's row holds its test data (up to 1 MB), and this is asked on every tick.
  const t = "state->published->trigger->settings->>";
  const rows = await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", enabled: "eq.true", [`${t}pieceName`]: `eq.${piece}`, [`${t}triggerName`]: `eq.${op}` });
  return rows.filter((f) => {
    const t = published(f)?.trigger.settings;
    return t?.pieceName === piece && t.triggerName === op;
  });
}

// ───────── A file arrives ─────────

/** Whether any running flow starts on a new file of this kind (or any kind). */
export async function wantsFiles(kind?: FileKind): Promise<boolean> {
  return (await liveWith("korefi", "new_file")).some((f) => {
    const want = String(published(f)!.trigger.settings.input.kind ?? "any");
    return !kind || want === "any" || want === kind;
  });
}

/** Starts every running flow waiting for this kind of file. Never throws: the file was taken either way. */
export async function fileArrived(file: StoredFile, summary: string): Promise<number> {
  try {
    const flows = (await liveWith("korefi", "new_file")).filter((f) => ["any", file.kind].includes(String(published(f)!.trigger.settings.input.kind ?? "any")));
    const payload = { file: { kind: file.kind, what: KIND_NAME[file.kind], name: file.name, from: file.from, at: new Date(file.at).toISOString(), rows: file.rows.length }, rows: file.rows.slice(0, 500), summary };
    for (const f of flows) start(f, "file", payload).catch((e) => console.warn("[moncafe] file-triggered run failed:", e instanceof Error ? e.message : e));
    return flows.length;
  } catch (e) {
    console.warn("[moncafe] file triggers failed:", e instanceof Error ? e.message : e);
    return 0;
  }
}

// ───────── A figure crosses a line ─────────

export const METRICS = {
  sales_change: { label: "Yesterday's net sales vs the same day last week (%)", unit: "%" },
  net_sales: { label: "Yesterday's net sales ($)", unit: "$" },
  chargebacks_week: { label: "Chargebacks last week ($)", unit: "$" },
  overtime_people: { label: "People going into overtime this week", unit: "" },
} as const;
export type Metric = keyof typeof METRICS;

/** The figure now, from the same reports the steps use. */
export async function measure(metric: string, now = new Date()): Promise<{ value: number; text: string; detail: Record<string, unknown> }> {
  switch (metric) {
    case "sales_change": {
      const days = (salesReport("since_last_month", now).byDay ?? []) as { date: string; net: number }[];
      const y = days.at(-1);
      const before = y && days.find((d) => Date.parse(d.date) === Date.parse(y.date) - 7 * 86_400_000);
      if (!y || !before || !before.net) throw new Error("There isn't a full week of sales to compare yet.");
      const pct = Math.round(((y.net - before.net) / before.net) * 1000) / 10;
      return { value: pct, text: `${pct > 0 ? "+" : ""}${pct}% (${usd(y.net)} vs ${usd(before.net)})`, detail: { day: y.date, net: y.net, sameDayLastWeek: before.date, netThen: before.net } };
    }
    case "net_sales": {
      const net = Number(salesReport("yesterday", now).totals.net);
      return { value: net, text: usd(net), detail: { net } };
    }
    case "chargebacks_week": {
      const r = chargebackReport("last_week", now);
      const charged = Math.round(r.byWeek.reduce((s, w) => s + w.charged, 0) * 100) / 100;
      return { value: charged, text: r.fmt.charged, detail: { charged, count: r.fmt.count, week: r.fmt.name } };
    }
    case "overtime_people": {
      const w = await watchOvertime((await getTimesheets(1, now, { current: true })).rows, now);
      return { value: w.totals.over, text: `${w.totals.over} ${w.totals.over === 1 ? "person" : "people"}`, detail: { over: w.summary.over, extraCost: w.summary.extraCost } };
    }
    default:
      throw new Error(`Unknown figure "${metric}".`);
  }
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const CHECK_EVERY = 15 * 60_000;

export const crossed = (value: number, check: string, line: number) => (check === "less_than" ? value < line : value > line);

/**
 * Called on every tick. Each running threshold flow is measured every 15 minutes and starts only when its figure
 * goes over the line (was under, or never measured, and now over); it can start again once it has been back under.
 */
export async function checkThresholds(now = new Date()): Promise<void> {
  for (const f of await liveWith("korefi", "threshold")) {
    const last = Number(f.state?.thresholdAt ?? 0);
    if (now.getTime() - last < CHECK_EVERY) continue;
    const i = published(f)!.trigger.settings.input;
    const line = Number(i.value);
    let m: Awaited<ReturnType<typeof measure>> | null = null;
    try {
      m = await measure(String(i.metric), now);
    } catch (e) {
      console.warn(`[moncafe] ${f.name}: couldn't measure ${i.metric}:`, e instanceof Error ? e.message : e);
    }
    const over = !!m && Number.isFinite(line) && crossed(m.value, String(i.check ?? "more_than"), line);
    const was = !!f.state?.thresholdOver;
    await db.update("mc_flows", f.id, { state: { ...f.state, thresholdAt: now.getTime(), thresholdOver: over, thresholdValue: m?.value ?? null } });
    if (over && !was && m) {
      const label = METRICS[i.metric as Metric]?.label ?? String(i.metric);
      start(f, "threshold", { metric: i.metric, label, value: m.value, text: m.text, line, check: i.check, ...m.detail, firedAt: now.toISOString() }).catch((e) => console.warn("[moncafe] threshold run failed:", e instanceof Error ? e.message : e));
    }
  }
}

// ───────── Webhook ─────────

/** The flow's private key: signed with the server's secret, so nothing is stored and it can't be guessed. */
export function hookKey(flowId: string): string {
  const secret = process.env.MONCAFE_HOOK_SECRET || process.env.GATE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!secret) throw new Error("Set MONCAFE_HOOK_SECRET to use web requests.");
  return createHmac("sha256", secret).update(`hook:${flowId}`).digest("base64url").slice(0, 24);
}

export const hookPath = (flowId: string) => `/api/moncafe/hooks/${flowId}?key=${hookKey(flowId)}`;

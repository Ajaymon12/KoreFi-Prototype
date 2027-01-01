// The API monitor's figures: the saved hours (server/apiCalls) added up by service. Server only.
import { gmailSetUp } from "./gmail";
import type { FailureView, MonitorView, OpView, ServiceStatus, ServiceView } from "@/lib/admin/apiMonitor";
import { aiConfigured, aiName } from "./ai";
import { liveHours, type HourCalls, type OpCount } from "./apiCalls";
import { callsTable, dbConfigured } from "./db";
import { linearConfigured } from "./linear";
import { DEMO_ORG, withOrg } from "./org";
import { claudeKey, openaiKey } from "./paid";
import { voiceConfigured, whatsappConfigured } from "./twilio";

const SERVICES: { id: string; name: string; use: string; setUp: () => boolean }[] = [
  { id: "ai", name: aiName(), use: "Agent answers, reading files, voice notes, live hearing", setUp: aiConfigured },
  { id: "claude", name: "Claude", use: "Questions in the phone app and the desktop chat", setUp: () => !!claudeKey() },
  { id: "openai", name: "OpenAI", use: "Live calls and speech to text", setUp: () => !!openaiKey() },
  { id: "deepgram", name: "Deepgram", use: "KoreFi's voice on calls", setUp: () => !!process.env.DEEPGRAM_API_KEY },
  { id: "supabase", name: "Supabase", use: "Database", setUp: dbConfigured },
  { id: "telegram", name: "Telegram", use: "Owner and staff chats", setUp: () => true }, // its key is a connection, not a setting
  { id: "twilio", name: "Twilio", use: "WhatsApp and phone calls", setUp: () => whatsappConfigured() || voiceConfigured() },
  { id: "sendblue", name: "Sendblue", use: "iMessage and SMS", setUp: () => !!process.env.SENDBLUE_API_KEY_ID },
  { id: "resend", name: "Resend", use: "Supplier orders, invites and password links", setUp: () => !!process.env.RESEND_API_KEY?.trim() },
  { id: "gmail", name: "Gmail", use: "Stock counts to managers", setUp: gmailSetUp },
  { id: "sheets", name: "Google Sheets", use: "Reading and writing sheets", setUp: () => true },
  { id: "linear", name: "Linear", use: "Feature requests", setUp: linearConfigured },
  { id: "web", name: "Web requests", use: "Addresses called by a flow's web request step", setUp: () => true },
];

type Row = { id: string; data: HourCalls };

export async function readMonitor(hours: number): Promise<MonitorView> {
  const since = Date.now() - hours * 3_600_000;
  // Whole hours: the first may start a little before the range does.
  const from = `${new Date(since).toISOString().slice(0, 13)}:00:00.000Z`;
  let saved: Row[] = [];
  let storeError: string | undefined;
  try {
    // Supabase answers with 1,000 rows at most.
    for (let offset = 0; ; offset += 1000) {
      const page = await callsTable.read<Row>({ select: "id,data", hour: `gte.${from}`, order: "hour.desc,id.asc", limit: "1000", offset: String(offset) });
      saved = saved.concat(page);
      if (page.length < 1000) break;
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    storeError = /tables are missing/.test(why) ? "Its table is missing: run supabase/api-monitor.sql in Supabase's SQL Editor." : why;
  }
  const rows = new Map(saved.map((r) => [r.id, r.data]));
  for (const r of liveHours()) if (r.data.hour >= from) rows.set(r.id, r.data);
  // Whether Twilio is set up depends on the org: its number is the demo's.
  return { hours, ...withOrg(DEMO_ORG, () => summarise([...rows].map(([id, data]) => ({ id, data })))), storeError };
}

/** For services whose own message isn't kept. */
const REASON: Record<number, string> = { 401: "The key wasn't accepted", 403: "The key isn't allowed to do this", 404: "Not found: the model or address may have changed", 429: "Too many requests, or out of credit" };

const latest = (a?: number, b?: number) => Math.max(a ?? 0, b ?? 0) || undefined;

export function summarise(rows: Row[]): { services: ServiceView[]; failures: FailureView[] } {
  const byService = new Map<string, Map<string, OpCount>>();
  const failures: FailureView[] = [];
  const nameOf = (id: string) => SERVICES.find((s) => s.id === id)?.name ?? id;
  for (const { id, data } of rows) {
    for (const [key, c] of Object.entries(data.ops)) {
      const cut = key.indexOf("|");
      const service = key.slice(0, cut);
      const op = key.slice(cut + 1);
      const ops = byService.get(service) ?? new Map<string, OpCount>();
      byService.set(service, ops);
      const t = ops.get(op);
      ops.set(op, t ? { n: t.n + c.n, failed: t.failed + c.failed, ms: t.ms + c.ms, max: Math.max(t.max, c.max), okAt: latest(t.okAt, c.okAt), failAt: latest(t.failAt, c.failAt), cost: t.cost === undefined && c.cost === undefined ? undefined : (t.cost ?? 0) + (c.cost ?? 0) } : c);
    }
    data.failures.forEach((f, i) => failures.push({ id: `${id}-${i}`, at: new Date(f.at).toISOString(), service: f.service, serviceName: nameOf(f.service), op: f.op, status: f.status, message: f.message || (f.status ? REASON[f.status] : undefined) || "", times: f.times, from: data.from }));
  }

  const known = SERVICES.map((s) => ({ id: s.id, name: s.name, use: s.use, setUp: s.setUp() }));
  // A service recorded by newer code than this server runs still shows.
  const others = [...byService.keys()].filter((id) => !SERVICES.some((s) => s.id === id)).map((id) => ({ id, name: id, use: "", setUp: true }));
  const services = [...known, ...others].map((s): ServiceView => {
    const ops = [...(byService.get(s.id) ?? [])].map(([op, c]): OpView => ({ op, calls: c.n, failed: c.failed, avgMs: c.n ? Math.round(c.ms / c.n) : 0, maxMs: c.max, cost: c.cost ?? null, lastAt: c.okAt || c.failAt ? new Date(latest(c.okAt, c.failAt)!).toISOString() : "", failing: (c.failAt ?? 0) > (c.okAt ?? 0) })).sort((a, b) => b.calls - a.calls);
    const calls = ops.reduce((n, o) => n + o.calls, 0);
    const failed = ops.reduce((n, o) => n + o.failed, 0);
    const last = [...ops].sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0];
    const status: ServiceStatus = !calls ? (s.setUp ? "no-calls" : "not-set-up") : last.failing ? "failing" : failed ? "some-failures" : "working";
    return { id: s.id, name: s.name, use: s.use, status, calls, failed, avgMs: calls ? Math.round(ops.reduce((n, o) => n + o.avgMs * o.calls, 0) / calls) : 0, maxMs: Math.max(0, ...ops.map((o) => o.maxMs)), lastAt: last?.lastAt || null, cost: ops.some((o) => o.cost !== null) ? ops.reduce((n, o) => n + (o.cost ?? 0), 0) : null, ops };
  });
  return { services, failures: failures.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200) };
}

"use client";
// Browser side of the Mon' Cafe engine: thin fetch wrappers over app/api/moncafe. No secrets pass through here.
import type { MenuBook, MenuChange } from "./menuBook";
import type { StockBook, StockChange } from "./stockBook";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PhoneView } from "@/lib/moncafe/server/phoneView";
import type { Knowledge, PreferenceChange } from "./knowledge";
import type { RestaurantChange } from "./restaurantChange";
import type { Turn } from "./server/assistant";
import type { CoverOption, ShiftRef } from "./server/cover";
import type { ChatReply } from "./server/agent";
import type { Insight } from "./server/insights";
import type { ScheduleAction } from "./server/invites";
import type { ScheduleAnswer, ScheduleFilter } from "./server/scheduleChat";
import type { OrderRow, PayoutWeeks } from "./server/payouts";
import type { BoardSpec, SavedBoard } from "./boards";
import type { ScheduleView } from "./server/weeks";
import { runTimeLabel, SCHEDULE_DASH, type RunTime } from "./scheduleAsk";
import type { Access, InviteView, LinkSent, LogEntry, Me, PersonView } from "./people";
import type { SalesPreview, SalesSummary } from "./sales";
import type { StorePayouts } from "./storePayouts";
import type { Messaging, ReadResult, SetupAnswer, SetupView } from "./setup";
import { DEFAULT_TZ, tzOr } from "./time";
import type { GmailView } from "./gmail";
import type { Delivery } from "./delivery";
import type { VendorsView } from "./vendors";
import type { FlowEditReply } from "./flowEdit";
import type { ConnectionView, FlowDefinition, FlowView, RunView, StatusView, Step, StepRun } from "./pieces";

/** Same shape as lib/finance/costSettings' CostSettings. */
export type CostsView = { food: { mode: "pct" | "month"; value: number }; staff: { mode: "pct" | "month"; value: number } };

export class ApiError extends Error {
  constructor(message: string, readonly setup = false) {
    super(message);
  }
}

async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path.startsWith("/api/") ? path : `/api/moncafe${path}`, {
      ...init,
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Can't reach the KoreFi server. Is `npm run dev` running?");
  }
  // Something was changed: what's remembered still shows, and is read again the next time it's opened.
  // (Asking for an agent's flow is a POST, but changes nothing.)
  if (res.ok && (init?.method ?? "GET") !== "GET" && !path.startsWith("/agents/")) changed = ++tick;
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (res.status === 404 && !data) throw new ApiError("The automation engine only runs with `npm run dev` (not on the static site).", true);
  if (!res.ok) throw new ApiError((data as { error?: string })?.error ?? `Error ${res.status}`, !!(data as { setup?: boolean })?.setup);
  return data as T;
}

// ───────── What was last read, kept until the page is reloaded ─────────
// A screen opened again shows it at once and reads it again quietly, so moving around has no loading. `tick` counts
// reads and changes in order: an answer asked for before a change never replaces it.
type Kept = { data: unknown; tick: number; at: number };
const kept = new Map<string, Kept>();
const reading = new Map<string, { tick: number; done: Promise<void> }>();
const watchers = new Set<() => void>();
let tick = 0;
let changed = 0;
/** Not read again within this long, unless something was changed. */
const FRESH = 10_000;

function keep(key: string, data: unknown, from = ++tick, at = Date.now()) {
  const old = kept.get(key);
  if (old && old.tick > from) return;
  kept.set(key, { data, tick: from, at });
  watchers.forEach((w) => w());
}
/** Someone signed out: the next person starts with nothing remembered. */
export function forgetAll() {
  kept.clear();
  changed = ++tick;
  meCache = tzCache = null;
  watchers.forEach((w) => w());
}
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
function isFresh(key: string) {
  const k = kept.get(key);
  // An agent's flow id never changes, so it's asked for once.
  return !!k && (key.startsWith("skill:") ? k.at > 0 : k.tick > changed && Date.now() - k.at < FRESH);
}
/** Reads `key` again. Screens asking at the same time share one request. */
function read(key: string, load: () => Promise<unknown>): Promise<void> {
  const now = reading.get(key);
  if (now && now.tick > changed) return now.done;
  const from = ++tick;
  const done = load()
    .then((d) => keep(key, d, from))
    .finally(() => reading.get(key)?.tick === from && reading.delete(key));
  reading.set(key, { tick: from, done });
  return done;
}
/** The list holds every agent in full, so opening one from it needs no loading. */
function keepFlows(flows: FlowView[], from: number) {
  for (const f of flows) {
    keep(`flow:${f.id}`, f, from);
    if (f.state?.skillId && !kept.has(`skill:${f.state.skillId}`)) keep(`skill:${f.state.skillId}`, f.id, from, 0);
  }
  return flows;
}

/** Running or waiting on people. Nothing goes on past a day (the engine stops waiting), so an older one was cut off, not going. */
export const stillGoing = (r: Pick<RunView, "status" | "started_at">) => (r.status === "paused" || r.status === "running") && Date.now() - Date.parse(r.started_at) < 25 * 3_600_000;

export const SCHEDULE_CHANGED = "moncafe-schedule";
/** A flow changed outside its builder (its run time, from chat): open dashboards re-read the flows. */
export const FLOWS_CHANGED = "moncafe-flows";

export const mc = {
  me: () => api<Me>("/me"),
  people: () => api<PersonView[]>("/people"),
  /** Emails someone an invite. The link comes back too, for when it can't be emailed. */
  addPerson: (p: Access & { name: string; email: string }) => api<LinkSent>("/people", { method: "POST", json: p }),
  /** KoreFi's team only: a new, empty restaurant and an invite for its first owner. */
  addCustomer: (p: { restaurant: string; name: string; email: string }) => api<LinkSent>("/api/admin/orgs", { method: "POST", json: p }),
  invites: () => api<InviteView[]>("/invites"),
  resendInvite: (id: string) => api<LinkSent>(`/invites/${id}`, { method: "POST" }),
  cancelInvite: (id: string) => api<void>(`/invites/${id}`, { method: "DELETE" }),
  setAccess: (id: string, access: Access) => api<{ ok: true }>(`/people/${id}`, { method: "PATCH", json: access }),
  resetPassword: (id: string) => api<LinkSent>(`/people/${id}`, { method: "PATCH", json: { reset: true } }),
  removePerson: (id: string) => api<void>(`/people/${id}`, { method: "DELETE" }),
  log: () => api<LogEntry[]>("/log"),
  /** Uploaded sales so far, or null. */
  sales: () => api<SalesSummary | null>("/sales"),
  /** What the delivery apps paid each store, by day, or null. */
  storePayouts: () => api<StorePayouts | null>("/store-payouts"),
  /** Food as a % of menu price, for what an offer brought back. */
  setFoodPct: (foodPct: number) => api<{ foodPct: number }>("/store-payouts", { method: "PATCH", json: { foodPct } }),
  /** What's in a sales file; `save` keeps it. */
  sendSales: (file: File, save: boolean) => {
    const body = new FormData();
    body.set("file", file);
    if (save) body.set("save", "yes");
    return api<SalesPreview>("/sales", { method: "POST", body });
  },
  /** A new restaurant's setup (/welcome). */
  setup: () => api<SetupView>("/setup"),
  answerSetup: (a: SetupAnswer) => api<SetupView>("/setup", { method: "POST", json: a }),
  /** What one file or website says about the restaurant. Saves nothing. */
  readSetup: (p: { website: string } | { file: File }) => {
    const body = new FormData();
    if ("file" in p) body.set("file", p.file);
    else body.set("website", p.website);
    return api<ReadResult>("/setup/read", { method: "POST", body });
  },
  /** A one-time link to KoreFi's own Telegram bot, and whether it has been used yet. */
  telegramLink: () => api<{ url: string | null }>("/setup/telegram", { method: "POST" }),
  telegramStarted: () => api<Messaging>("/setup/telegram"),
  clearSales: () => api<void>("/sales", { method: "DELETE" }),
  /** Your own Claude connections. */
  claudeLinks: () => api<{ id: string; connectedAt: string }[]>("/claude"),
  removeClaudeLink: (id: string) => api<void>(`/claude/${id}`, { method: "DELETE" }),
  status: () => api<StatusView>("/status"),
  /** The Payout check dashboard's figures; `query`: from, to, app, outlet (each may repeat). */
  payoutWeeks: (query: string) => api<PayoutWeeks>(`/payouts/weeks?${query}`),
  /** The payout check's orders to look at, for the week starting on this Monday. */
  payoutOrders: (week: string) => api<OrderRow[]>(`/payouts/orders?week=${week}`),
  whatsapp: () => api<PhoneView>("/whatsapp"),
  sendblue: () => api<PhoneView>("/sendblue"),
  /** The Gmail KoreFi sends from. Connecting it is a page of Google's: /api/moncafe/gmail/start. */
  gmail: () => api<GmailView>("/gmail"),
  testGmail: () => api<{ to: string }>("/gmail/test", { method: "POST" }),
  disconnectGmail: () => api<void>("/gmail", { method: "DELETE" }),
  /** Each supplier's email and prices. */
  vendors: () => api<VendorsView>("/vendors"),
  addVendor: (v: { name: string; email: string }) => api<void>("/vendors", { method: "POST", json: v }),
  removeVendor: (name: string) => api<void>("/vendors", { method: "DELETE", json: { name } }),
  saveVendor: (v: { name: string; email: string; prices: Record<string, number>; delivery?: Delivery }) => api<void>("/vendors", { method: "PUT", json: v }),
  /** A restaurant's own Sendblue account. Texts `to` a test before it's saved. */
  connectSendblue: (p: { keyId: string; secret: string; from: string; to: string }) => api<{ number: string }>("/sendblue", { method: "POST", json: p }),
  connections: () => api<ConnectionView[]>("/connections"),
  connectTelegram: (token: string) => api<ConnectionView>("/connections", { method: "POST", json: { token } }),
  /** A bot that plays a staff member in the schedule demo. */
  connectStaff: (token: string, plays: string) => api<ConnectionView>("/connections", { method: "POST", json: { token, plays } }),
  setStaffChat: (id: string, staffChatId: string, staffChatTitle: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { staffChatId, staffChatTitle } }),
  /** A week's staff schedule (its Monday; the newest without), with each shift's reply. */
  schedule: (week?: string) => api<ScheduleView>(`/schedule${week ? `?week=${week}` : ""}`),
  /** What stands out in a week, most useful first. */
  scheduleInsights: (week: string) => api<Insight[]>(`/schedule/insights?week=${week}`),
  /** Who can take a shift, within the rules. */
  whoCanTake: (week: string, shift: ShiftRef) => api<CoverOption[]>("/schedule/cover", { method: "POST", json: { week, shift } }),
  /** Changes the schedule. Staff and managers are told on Telegram. Open schedules reload. */
  changeSchedule: async (a: ScheduleAction) => {
    const r = await api<{ text: string }>("/schedule", { method: "POST", json: a });
    window.dispatchEvent(new Event(SCHEDULE_CHANGED));
    return r.text;
  },
  /** When the flow that keeps the Staff schedule dashboard runs. The draft and the running version both move. */
  setScheduleRunTime: async (time: RunTime) => {
    const flows = await api<FlowView[]>("/flows");
    // A duplicate that has run keeps the same dashboard, but the original is the one that runs it.
    const f = flows.find((x) => x.state?.dashboard?.id === SCHEDULE_DASH && !x.state.copyOf) ?? flows.find((x) => x.state?.skillId === "schedule");
    if (!f) throw new Error("The Schedule generation agent isn't set up yet. Open it under Agents first.");
    await api<FlowView>(`/flows/${f.id}/trigger`, { method: "POST", json: { time } });
    window.dispatchEvent(new Event(FLOWS_CHANGED));
    const [when, at] = runTimeLabel(time).split(", ");
    return `Done. The schedule agent now runs ${when.replace(/^Every/, "every").replace(/^Daily/, "every day")} at ${at}, and sends the summary on Telegram and WhatsApp then.`;
  },
  boards: () => api<SavedBoard[]>("/dashboards"),
  /** `spec` null removes it. */
  saveBoard: (id: string, spec: BoardSpec | null) => api<{ ok: true }>("/dashboards", { method: "PUT", json: { id, spec } }),
  /** The KoreFi chat agent: answers from the data tools and drafts flows (api/moncafe/chat). */
  chat: async (text: string, history: Turn[], model?: string, about?: string, board?: BoardSpec) => {
    const r = await api<ChatReply>("/chat", { method: "POST", json: { text, history, model, about, board } });
    if (r.flow) window.dispatchEvent(new Event(FLOWS_CHANGED));
    return r;
  },
  askSchedule: (text: string, history: Turn[], view?: ScheduleFilter, model?: string) => api<ScheduleAnswer>("/schedule/ask", { method: "POST", json: { text, history, view, model } }),
  connectGoogleSheet: (sheetUrl: string, name: string) => api<ConnectionView>("/connections", { method: "POST", json: { sheetUrl, name } }),
  setDefaultChat: (id: string, defaultChatId: string, defaultChatTitle: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { defaultChatId, defaultChatTitle } }),
  /** Points a connected Google Sheet at another sheet; the agents reading it keep the same connection. */
  replaceSheet: (id: string, sheetUrl: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { sheetUrl } }),
  disconnect: (id: string) => api<void>(`/connections/${id}`, { method: "DELETE" }),
  setManagerChat: (id: string, managerId: string, managerChat?: { id: string; title: string }) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { managerId, managerChat } }),
  findChats: (id: string) => api<{ id: string; title: string; type: string; at: number }[]>(`/connections/${id}/chats`, { method: "POST" }),
  testMessage: (id: string, chatId?: string) => api<{ ok: true }>(`/connections/${id}/test`, { method: "POST", json: { chatId } }),
  previewSheet: (id: string) => api<{ ok: true; rows: Record<string, string>[]; count: number }>(`/connections/${id}/test`, { method: "POST" }),
  flows: () => {
    const from = ++tick;
    return api<FlowView[]>("/flows").then((l) => keepFlows(l, from));
  },
  flow: (id: string) => api<FlowView>(`/flows/${id}`),
  createFlow: (templateId: string) => api<FlowView>("/flows", { method: "POST", json: { templateId } }),
  /** A copy of the flow's latest edits, switched off. */
  duplicateFlow: (id: string) => api<FlowView>("/flows", { method: "POST", json: { copyOf: id } }),
  /** `base`: the updated_at the edit was made on; refused when someone else has changed the flow since. */
  saveFlow: (id: string, patch: { base?: string; name?: string; enabled?: boolean; definition?: FlowDefinition; layout?: Record<string, { x: number; y: number }> }) => api<FlowView>(`/flows/${id}`, { method: "PUT", json: patch }),
  /** "Edit with chat" in the builder: the steps with the asked-for changes, to read and apply. Saves nothing. */
  editFlow: (id: string, text: string, history: Turn[], steps: Step[]) => api<FlowEditReply>(`/flows/${id}/edit`, { method: "POST", json: { text, history, steps } }),
  deleteFlow: (id: string) => api<void>(`/flows/${id}`, { method: "DELETE" }),
  /** The flow's private web address (trigger: When a Web Request Arrives). */
  hookPath: (id: string) => api<{ path: string }>(`/flows/${id}/hook`),
  runFlow: (id: string) => api<RunView>(`/flows/${id}/run`, { method: "POST" }).then((r) => {
    window.dispatchEvent(new Event(FLOWS_CHANGED)); // Its dashboard may be new, or have a new summary.
    return r;
  }),
  /** A published version back into the draft (Versions → Restore). */
  restoreVersion: (id: string, n: number) => api<FlowView>(`/flows/${id}/versions`, { method: "POST", json: { n } }),
  /** `approve`: the sending steps the owner approved in the publish dialog (lib/moncafe/access). */
  publish: (id: string, approve: string[] = []) => api<FlowView>(`/flows/${id}/publish`, { method: "POST", json: { approve } }),
  testStep: (id: string, definition: FlowDefinition, step: string) => api<{ step: StepRun; samples: Record<string, unknown> }>(`/flows/${id}/test-step`, { method: "POST", json: { definition, step } }),
  /** Food and staff cost settings (the Daily P&L agent's; Telegram sets them too). */
  costs: () => api<CostsView>("/costs"),
  saveCosts: (c: CostsView) => api<CostsView>("/costs", { method: "PUT", json: c }),
  /** What every agent knows about the restaurant (the My restaurant page). */
  knowledge: () => api<Knowledge>("/knowledge"),
  menu: () => api<MenuBook>("/menu"),
  changeMenu: (c: MenuChange) => api<MenuBook>("/menu", { method: "PUT", json: c }),
  changeRestaurant: (c: RestaurantChange) => api<Knowledge>("/restaurant", { method: "PUT", json: c }),
  stockList: () => api<StockBook>("/stock-list"),
  changeStock: (c: StockChange) => api<StockBook>("/stock-list", { method: "PUT", json: c }),
  changePreference: (c: PreferenceChange) => api<Knowledge>("/knowledge", { method: "PUT", json: c }),
  saveKnowledge: (k: Partial<Knowledge>) => ((tzCache = null), api<Knowledge>("/knowledge", { method: "PUT", json: k })),
  /** The flow behind a KoreFi agent (created, published and on, the first time). */
  agentFlow: (skillId: string) => {
    const from = ++tick;
    return api<FlowView>(`/agents/${skillId}`, { method: "POST" }).then((f) => {
      keep(`flow:${f.id}`, f, from);
      return f;
    });
  },
  runs: (flowId?: string) => api<RunView[]>(`/runs${flowId ? `?flowId=${flowId}` : ""}`),
  /** Every run of the last `days` days, newest first, without its steps. `more`: there were too many to list. */
  activity: (days: number) => api<{ runs: Pick<RunView, "id" | "flow_id" | "status" | "started_at">[]; more: boolean }>(`/runs?days=${days}`),
  /** One run, or undefined. */
  run: (id: string) => api<RunView[]>(`/runs?id=${encodeURIComponent(id)}`).then((r) => r[0]),
  /** Reads the runs still going again, and gives the change to make to the list. Only those: a run can hold over 1 MB. */
  refreshRuns: async (runs: RunView[]) => {
    const fresh = await Promise.all(runs.filter(stillGoing).map((r) => mc.run(r.id)));
    return (list: RunView[] | null) => list && list.map((r) => fresh.find((f) => f?.id === r.id) ?? r);
  },
  /** A file for the Auto ordering agent (its shifts or order list); `kind` left out: what it asked for. */
  sendFile: (file: File, kind?: AgentFileKind) => {
    const body = new FormData();
    body.append("file", file);
    if (kind) body.append("kind", kind);
    return api<{ kind: AgentFileKind; summary: string }>("/files", { method: "POST", body });
  },
  sendSheetLink: (sheetUrl: string, kind?: AgentFileKind) => api<{ kind: AgentFileKind; summary: string }>("/files", { method: "POST", json: { sheetUrl, kind } }),
  /** The file kept for `kind`: its name, where it came from, when (ms) and how many rows. */
  fileInfo: (kind: AgentFileKind) => api<{ name: string; from: "chat" | "telegram"; at: number; rows: number; sheet: boolean } | null>(`/files?kind=${kind}`),
};

export type AgentFileKind = "shifts" | "order-list" | "staff";
/** A CSV to try the Auto ordering agent's file upload with. */
export const sampleFileUrl = (kind: AgentFileKind) => `/api/moncafe/files?sample=${kind}`;

/**
 * Loads when mounted, again when `key` changes and on reload(), with loading and error state.
 * `cache`: the name to remember it by (one per thing read, the same everywhere it's read). Opened again, it's there
 * straight away and is read again quietly; `loading` and `error` are then only for when there's nothing to show.
 */
export function useMc<T>(load: () => Promise<T>, key = "", cache?: string) {
  const [own, setOwn] = useState<T | null>(null);
  const shared = useSyncExternalStore(watch, () => (cache === undefined ? null : ((kept.get(cache)?.data ?? null) as T | null)), () => null);
  // While another `key` loads, what was showing stays.
  const data = cache === undefined ? own : (shared ?? own);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const asked = useRef(0);
  useEffect(() => {
    let alive = true;
    const again = asked.current !== nonce;
    asked.current = nonce;
    const loaded: Promise<unknown> =
      cache === undefined
        ? load().then((d) => alive && setOwn(d))
        : (!again && isFresh(cache) ? Promise.resolve() : read(cache, load)).then(() => alive && setOwn((kept.get(cache)?.data ?? null) as T | null));
    loaded
      .then(() => alive && setError(null))
      .catch((e) => alive && setError(e instanceof ApiError ? e : new ApiError(String(e))))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // `load` is a fresh closure each render; `key` says when it asks for something different.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cache, nonce]);
  const reload = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);
  const setData = useCallback(
    (next: T | null | ((d: T | null) => T | null)) => {
      if (cache === undefined) return setOwn(next);
      keep(cache, typeof next === "function" ? (next as (d: T | null) => T | null)((kept.get(cache)?.data ?? null) as T | null) : next);
    },
    [cache],
  );
  const showing = cache !== undefined && data !== null;
  return { data, error: showing ? null : error, loading: loading && !showing, reload, setData };
}

let meCache: Promise<Me | null> | null = null;
/** Who is signed in, read once per page load. Null until it's known, and where there's no server (the static site). */
export function useMe(): Me | null {
  const me = useSyncExternalStore(watch, () => (kept.get("me")?.data ?? null) as Me | null, () => null);
  useEffect(() => {
    meCache ??= mc.me().then((m) => (keep("me", m), m)).catch(() => ((meCache = null), null));
  }, []);
  return me;
}

let tzCache: Promise<string> | null = null;
/** The restaurant's time zone (Settings → General), read once per page: shown beside schedule times. */
export function useTimezone(): string {
  const tz = useSyncExternalStore(watch, () => (kept.get("tz")?.data ?? DEFAULT_TZ) as string, () => DEFAULT_TZ);
  useEffect(() => {
    tzCache ??= mc.knowledge().then((k) => tzOr(k.timezone), () => DEFAULT_TZ).then((t) => (keep("tz", t), t));
  }, []);
  return tz;
}

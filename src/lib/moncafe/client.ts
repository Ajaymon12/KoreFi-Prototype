"use client";
// Browser side of the Mon' Cafe engine: thin fetch wrappers over app/api/moncafe. No secrets pass through here.
import { useCallback, useEffect, useState } from "react";
import type { WhatsAppView } from "@/app/api/moncafe/whatsapp/route.api";
import type { Knowledge } from "./knowledge";
import type { Turn } from "./server/assistant";
import type { CoverOption, ShiftRef } from "./server/cover";
import type { ChatReply } from "./server/agent";
import type { Insight } from "./server/insights";
import type { ScheduleAction } from "./server/invites";
import type { ScheduleAnswer, ScheduleFilter } from "./server/scheduleChat";
import type { ScheduleView } from "./server/weeks";
import { runTimeLabel, SCHEDULE_DASH, type RunTime } from "./scheduleAsk";
import { DEFAULT_TZ, tzOr } from "./time";
import type { ConnectionView, FlowDefinition, FlowView, RunView, StatusView, StepRun } from "./pieces";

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
    res = await fetch(`/api/moncafe${path}`, {
      ...init,
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Can't reach the KoreFi server. Is `npm run dev` running?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (res.status === 404 && !data) throw new ApiError("The automation engine only runs with `npm run dev` (not on the static site).", true);
  if (!res.ok) throw new ApiError((data as { error?: string })?.error ?? `Error ${res.status}`, !!(data as { setup?: boolean })?.setup);
  return data as T;
}

export const SCHEDULE_CHANGED = "moncafe-schedule";
/** A flow changed outside its builder (its run time, from chat): open dashboards re-read the flows. */
export const FLOWS_CHANGED = "moncafe-flows";

export const mc = {
  status: () => api<StatusView>("/status"),
  whatsapp: () => api<WhatsAppView>("/whatsapp"),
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
    const f = flows.find((x) => x.state?.dashboard?.id === SCHEDULE_DASH) ?? flows.find((x) => x.state?.skillId === "schedule");
    if (!f) throw new Error("The Schedule generation agent isn't set up yet. Open it under Agents first.");
    await api<FlowView>(`/flows/${f.id}/trigger`, { method: "POST", json: { time } });
    window.dispatchEvent(new Event(FLOWS_CHANGED));
    const [when, at] = runTimeLabel(time).split(", ");
    return `Done. The schedule agent now runs ${when.replace(/^Every/, "every").replace(/^Daily/, "every day")} at ${at}, and sends the summary on Telegram and WhatsApp then.`;
  },
  /** The KoreFi chat agent: answers from the data tools and drafts flows (api/moncafe/chat). */
  chat: async (text: string, history: Turn[]) => {
    const r = await api<ChatReply>("/chat", { method: "POST", json: { text, history } });
    if (r.flow) window.dispatchEvent(new Event(FLOWS_CHANGED));
    return r;
  },
  askSchedule: (text: string, history: Turn[], view?: ScheduleFilter) => api<ScheduleAnswer>("/schedule/ask", { method: "POST", json: { text, history, view } }),
  connectGoogleSheet: (sheetUrl: string, name: string) => api<ConnectionView>("/connections", { method: "POST", json: { sheetUrl, name } }),
  setDefaultChat: (id: string, defaultChatId: string, defaultChatTitle: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { defaultChatId, defaultChatTitle } }),
  /** Points a connected Google Sheet at another sheet; the agents reading it keep the same connection. */
  replaceSheet: (id: string, sheetUrl: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { sheetUrl } }),
  disconnect: (id: string) => api<void>(`/connections/${id}`, { method: "DELETE" }),
  setManagerChat: (id: string, managerId: string, managerChat?: { id: string; title: string }) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { managerId, managerChat } }),
  findChats: (id: string) => api<{ id: string; title: string; type: string; at: number }[]>(`/connections/${id}/chats`, { method: "POST" }),
  testMessage: (id: string, chatId?: string) => api<{ ok: true }>(`/connections/${id}/test`, { method: "POST", json: { chatId } }),
  previewSheet: (id: string) => api<{ ok: true; rows: Record<string, string>[]; count: number }>(`/connections/${id}/test`, { method: "POST" }),
  flows: () => api<FlowView[]>("/flows"),
  flow: (id: string) => api<FlowView>(`/flows/${id}`),
  createFlow: (templateId: string) => api<FlowView>("/flows", { method: "POST", json: { templateId } }),
  saveFlow: (id: string, patch: { name?: string; enabled?: boolean; definition?: FlowDefinition; layout?: Record<string, { x: number; y: number }> }) => api<FlowView>(`/flows/${id}`, { method: "PUT", json: patch }),
  deleteFlow: (id: string) => api<void>(`/flows/${id}`, { method: "DELETE" }),
  /** The flow's private web address (trigger: When a Web Request Arrives). */
  hookPath: (id: string) => api<{ path: string }>(`/flows/${id}/hook`),
  runFlow: (id: string) => api<RunView>(`/flows/${id}/run`, { method: "POST" }),
  /** A published version back into the draft (Versions → Restore). */
  restoreVersion: (id: string, n: number) => api<FlowView>(`/flows/${id}/versions`, { method: "POST", json: { n } }),
  /** `approve`: the sending steps the owner approved in the publish dialog (lib/moncafe/access). */
  publish: (id: string, approve: string[] = []) => api<FlowView>(`/flows/${id}/publish`, { method: "POST", json: { approve } }),
  testStep: (id: string, definition: FlowDefinition, step: string) => api<{ step: StepRun; samples: Record<string, unknown> }>(`/flows/${id}/test-step`, { method: "POST", json: { definition, step } }),
  /** Food and staff cost settings (the Daily P&L agent's; Telegram sets them too). */
  costs: () => api<CostsView>("/costs"),
  saveCosts: (c: CostsView) => api<CostsView>("/costs", { method: "PUT", json: c }),
  /** What every agent knows about the restaurant (Settings). */
  knowledge: () => api<Knowledge>("/knowledge"),
  saveKnowledge: (k: Partial<Knowledge>) => ((tzCache = null), api<Knowledge>("/knowledge", { method: "PUT", json: k })),
  /** The flow behind a KoreFi agent (created, published and on, the first time). */
  agentFlow: (skillId: string) => api<FlowView>(`/agents/${skillId}`, { method: "POST" }),
  runs: (flowId?: string) => api<RunView[]>(`/runs${flowId ? `?flowId=${flowId}` : ""}`),
  /** One run, or undefined. */
  run: (id: string) => api<RunView[]>(`/runs?id=${encodeURIComponent(id)}`).then((r) => r[0]),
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

/** Loads when mounted, again when `key` changes and on reload(), with loading and error state. */
export function useMc<T>(load: () => Promise<T>, key = "") {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    load()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e instanceof ApiError ? e : new ApiError(String(e))))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // `load` is a fresh closure each render; `key` says when it asks for something different.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce]);
  const reload = useCallback(() => {
    setLoading(true);
    setNonce((n) => n + 1);
  }, []);
  return { data, error, loading, reload, setData };
}

let tzCache: Promise<string> | null = null;
/** The restaurant's time zone (Settings → Restaurant), read once per page: shown beside schedule times. */
export function useTimezone(): string {
  const [tz, setTz] = useState(DEFAULT_TZ);
  useEffect(() => {
    let alive = true;
    (tzCache ??= mc.knowledge().then((k) => tzOr(k.timezone), () => DEFAULT_TZ)).then((t) => alive && setTz(t));
    return () => {
      alive = false;
    };
  }, []);
  return tz;
}

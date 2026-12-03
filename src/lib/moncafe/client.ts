"use client";
// Browser side of the Mon' Cafe engine: thin fetch wrappers over app/api/moncafe. No secrets pass through here.
import { useCallback, useEffect, useState } from "react";
import type { ConnectionView, FlowDefinition, FlowView, RunView, StatusView, StepRun } from "./pieces";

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

export const mc = {
  status: () => api<StatusView>("/status"),
  connections: () => api<ConnectionView[]>("/connections"),
  connectTelegram: (token: string) => api<ConnectionView>("/connections", { method: "POST", json: { token } }),
  setDefaultChat: (id: string, defaultChatId: string, defaultChatTitle: string) => api<ConnectionView>(`/connections/${id}`, { method: "PATCH", json: { defaultChatId, defaultChatTitle } }),
  disconnect: (id: string) => api<void>(`/connections/${id}`, { method: "DELETE" }),
  findChats: (id: string) => api<{ id: string; title: string; type: string; at: number }[]>(`/connections/${id}/chats`, { method: "POST" }),
  testMessage: (id: string, chatId?: string) => api<{ ok: true }>(`/connections/${id}/test`, { method: "POST", json: { chatId } }),
  flows: () => api<FlowView[]>("/flows"),
  flow: (id: string) => api<FlowView>(`/flows/${id}`),
  createFlow: (templateId: string) => api<FlowView>("/flows", { method: "POST", json: { templateId } }),
  saveFlow: (id: string, patch: { name?: string; enabled?: boolean; definition?: FlowDefinition }) => api<FlowView>(`/flows/${id}`, { method: "PUT", json: patch }),
  deleteFlow: (id: string) => api<void>(`/flows/${id}`, { method: "DELETE" }),
  runFlow: (id: string) => api<RunView>(`/flows/${id}/run`, { method: "POST" }),
  publish: (id: string) => api<FlowView>(`/flows/${id}/publish`, { method: "POST" }),
  testStep: (id: string, definition: FlowDefinition, step: string) => api<{ step: StepRun; samples: Record<string, unknown> }>(`/flows/${id}/test-step`, { method: "POST", json: { definition, step } }),
  /** The flow behind a KoreFi agent (created, published and on, the first time). */
  agentFlow: (skillId: string) => api<FlowView>(`/agents/${skillId}`, { method: "POST" }),
  runs: (flowId?: string) => api<RunView[]>(`/runs${flowId ? `?flowId=${flowId}` : ""}`),
};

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

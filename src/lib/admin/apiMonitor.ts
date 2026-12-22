// What the API monitor shows (Dashboard → API monitor). Shared by the page and server/apiMonitor, so no secrets here.

export type ServiceStatus = "failing" | "some-failures" | "working" | "no-calls" | "not-set-up";
export type OpView = { op: string; calls: number; failed: number; avgMs: number; maxMs: number; /** Estimated US dollars; null when it isn't priced (server/prices). */ cost: number | null; lastAt: string; /** The latest call failed. */ failing: boolean };
export type ServiceView = { id: string; name: string; use: string; status: ServiceStatus; calls: number; failed: number; avgMs: number; maxMs: number; lastAt: string | null; cost: number | null; ops: OpView[] };
/** Failures with the same cause in the same hour are one entry; `times` is how many. */
export type FailureView = { id: string; at: string; service: string; serviceName: string; op: string; status: number | null; message: string; times: number; from: string };
export type MonitorView = { hours: number; services: ServiceView[]; failures: FailureView[]; /** Saved history couldn't be read: only this server's own recent calls are shown. */ storeError?: string };

export const RANGES = [
  { hours: 24, label: "24 hours" },
  { hours: 24 * 7, label: "7 days" },
] as const;

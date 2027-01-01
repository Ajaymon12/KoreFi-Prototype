"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ChipButton, FilterChip } from "@/components/ui/FilterChip";
import { ReportTable, type TableColumn } from "@/components/ui/ReportTable";
import { StatusBadge } from "@/components/dashboard/primitives";
import { StatRow } from "@/components/mvp2/parts";
import { RANGES, type FailureView, type MonitorView, type OpView, type ServiceStatus, type ServiceView } from "@/lib/admin/apiMonitor";

// Dashboard → API monitor: is each outside service answering, how often it's called, how fast, and what went wrong.
// Real figures, recorded from the Mon' Cafe engine's own calls (lib/moncafe/server/apiCalls). Opening a service
// shows what it was used for and keeps only its failures. Report only. Refreshes every minute while it's on screen.

const REFRESH = 60_000;
const STATUS: Record<ServiceStatus, { label: string; tone: "danger" | "warning" | "success" | "neutral"; rank: number }> = {
  failing: { label: "Last call failed", tone: "danger", rank: 4 },
  "some-failures": { label: "Some failures", tone: "warning", rank: 3 },
  working: { label: "Working", tone: "success", rank: 2 },
  "no-calls": { label: "No calls", tone: "neutral", rank: 1 },
  "not-set-up": { label: "Not set up", tone: "neutral", rank: 0 },
};

const num = (n: number) => n.toLocaleString("en-US");
const time = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const share = (failed: number, calls: number) => {
  const p = (failed / calls) * 100;
  return p < 0.1 ? "under 0.1%" : `${p.toFixed(1)}%`;
};
const money = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);
const none = <span className="text-(--color-text-tertiary)">—</span>;
const failedCell = (r: { failed: number }) => (r.failed ? <span className="text-(--color-text-danger)">{num(r.failed)}</span> : "0");

const serviceColumns: TableColumn<ServiceView>[] = [
  { key: "name", header: "Service", cell: (s) => s.name, sub: (s) => s.use, sort: (s) => s.name },
  { key: "status", header: "Status", cell: (s) => <StatusBadge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</StatusBadge>, sort: (s) => STATUS[s.status].rank },
  { key: "calls", header: "Calls", align: "right", cell: (s) => num(s.calls), sort: (s) => s.calls },
  { key: "failed", header: "Failed", align: "right", cell: failedCell, sub: (s) => (s.failed ? share(s.failed, s.calls) : undefined), sort: (s) => s.failed },
  { key: "avg", header: "Average time", align: "right", cell: (s) => (s.calls ? time(s.avgMs) : none), sort: (s) => s.avgMs },
  { key: "max", header: "Slowest", align: "right", cell: (s) => (s.calls ? time(s.maxMs) : none), sort: (s) => s.maxMs },
  { key: "cost", header: "Est. cost", align: "right", cell: (s) => (s.cost === null ? none : money(s.cost)), sort: (s) => s.cost ?? -1 },
  { key: "last", header: "Last call", cell: (s) => (s.lastAt ? when(s.lastAt) : none), sort: (s) => s.lastAt ?? "" },
];

const opColumns: TableColumn<OpView>[] = [
  { key: "op", header: "Used for", cell: (o) => o.op, sort: (o) => o.op },
  { key: "status", header: "Status", cell: (o) => (o.failing ? <StatusBadge tone="danger">Last call failed</StatusBadge> : o.failed ? <StatusBadge tone="warning">Some failures</StatusBadge> : <StatusBadge tone="success">Working</StatusBadge>) },
  { key: "calls", header: "Calls", align: "right", cell: (o) => num(o.calls), sort: (o) => o.calls },
  { key: "failed", header: "Failed", align: "right", cell: failedCell, sort: (o) => o.failed },
  { key: "avg", header: "Average time", align: "right", cell: (o) => time(o.avgMs), sort: (o) => o.avgMs },
  { key: "max", header: "Slowest", align: "right", cell: (o) => time(o.maxMs), sort: (o) => o.maxMs },
  { key: "cost", header: "Est. cost", align: "right", cell: (o) => (o.cost === null ? none : money(o.cost)), sort: (o) => o.cost ?? -1 },
  { key: "last", header: "Last call", cell: (o) => (o.lastAt ? when(o.lastAt) : none), sort: (o) => o.lastAt },
];

const failureColumns: TableColumn<FailureView>[] = [
  { key: "at", header: "Last seen", cell: (f) => when(f.at), sort: (f) => f.at },
  { key: "service", header: "Service", cell: (f) => f.serviceName, sub: (f) => f.op, sort: (f) => f.serviceName },
  { key: "what", header: "What went wrong", cell: (f) => <span className="block max-w-[520px] whitespace-normal">{f.message || "The service gave no reason"}</span> },
  { key: "code", header: "Code", cell: (f) => f.status ?? none, sort: (f) => f.status ?? 0 },
  { key: "times", header: "Times", align: "right", cell: (f) => num(f.times), sort: (f) => f.times },
  { key: "from", header: "Called from", cell: (f) => <span className="text-(--color-text-secondary)">{f.from}</span>, sort: (f) => f.from },
];

async function load(hours: number): Promise<MonitorView> {
  const res = await fetch(`/api/admin/monitor?hours=${hours}`, { cache: "no-store" }).catch(() => null);
  if (!res) throw new Error("Can't reach the KoreFi server.");
  const data = await res.json().catch(() => null);
  if (!data) throw new Error("The API monitor needs the KoreFi server; it isn't on the static site.");
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export function ApiMonitor() {
  const [hours, setHours] = useState<number>(RANGES[0].hours);
  const [view, setView] = useState<MonitorView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    const run = () =>
      load(hours)
        .then((v) => {
          if (gone) return;
          setView(v);
          setError(null);
        })
        .catch((e: Error) => !gone && setError(e.message))
        .finally(() => !gone && setLoading(false));
    void run();
    const t = setInterval(() => document.visibilityState === "visible" && void run(), REFRESH);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [hours, again]);

  // The detail opens under the list, usually off screen.
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openId) detail.current?.scrollIntoView({ block: "start" });
  }, [openId]);

  const refresh = useCallback(() => {
    setLoading(true);
    setAgain((n) => n + 1);
  }, []);

  if (!view) return <p role="status" className="px-4 py-16 text-center text-body-md text-(--color-text-secondary)">{error ?? "Loading…"}</p>;

  const open = view.services.find((s) => s.id === openId) ?? null;
  const used = view.services.filter((s) => s.calls);
  const failing = used.filter((s) => s.status === "failing");
  const calls = used.reduce((n, s) => n + s.calls, 0);
  const failed = used.reduce((n, s) => n + s.failed, 0);
  const priced = view.services.filter((s) => s.cost !== null).sort((a, b) => b.cost! - a.cost!);
  const range = RANGES.find((r) => r.hours === view.hours)!.label;

  return (
    <div className="space-y-4 p-4">
      {(error || view.storeError) && (
        <p role="alert" className="rounded-medium bg-(--color-danger-lightest) px-4 py-3 text-body-md text-(--color-danger-darkest)">
          {error ? `Couldn't refresh, so these figures may be old. ${error}` : `The saved history couldn't be read, so only this server's recent calls are shown. ${view.storeError}`}
        </p>
      )}
      <StatRow
        label="Outside services at a glance"
        stats={[
          { label: "Last call failed", value: failing.length, tone: failing.length ? "danger" : undefined, sub: failing.length ? failing.map((s) => s.name).join(", ") : used.length ? `None of the ${used.length} services used` : "No calls recorded yet" },
          { label: "Calls", value: num(calls), sub: `Last ${range}` },
          { label: "Failed calls", value: num(failed), sub: failed ? `${share(failed, calls)} of all calls` : "None" },
          { label: "Estimated cost", value: money(priced.reduce((n, s) => n + s.cost!, 0)), sub: priced.length ? `Most on ${priced[0].name}: ${money(priced[0].cost!)}` : "Nothing charged yet" },
        ]}
      />
      <ReportTable
        title="Services"
        description="Costs are estimates from list prices for Gemini, Claude, OpenAI and Deepgram. Gemini is free on Google's free plan, and its live hearing on calls isn't included. Check the provider's bill for the real amount."
        columns={serviceColumns}
        rows={view.services}
        rowKey={(s) => s.id}
        chips={<FilterChip label={hours === RANGES[0].hours ? `Period: ${RANGES[0].label}` : "Period"} anyLabel={RANGES[0].label} options={RANGES.slice(1).map((r) => r.label)} value={hours === RANGES[0].hours ? null : RANGES.find((r) => r.hours === hours)!.label} onChange={(v) => {
          setLoading(true);
          setHours(RANGES.find((r) => r.label === v)?.hours ?? RANGES[0].hours);
        }} />}
        actions={
          <ChipButton onClick={refresh} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            Refresh
          </ChipButton>
        }
        noun="services"
        pageSize={20}
        initialSort={{ key: "status", dir: "desc" }}
        onRowClick={(s) => setOpenId((id) => (id === s.id ? null : s.id))}
        selectedKey={openId}
      />
      <div ref={detail} className="space-y-4">
      {open && (
        <ReportTable
          key={open.id}
          title={open.name}
          description="What it was used for"
          columns={opColumns}
          rows={open.ops}
          rowKey={(o) => o.op}
          actions={
            <ChipButton icon={X} onClick={() => setOpenId(null)}>
              Close
            </ChipButton>
          }
          noun="uses"
          initialSort={{ key: "calls", dir: "desc" }}
          empty={open.status === "not-set-up" ? "This service isn't set up on this server." : "No calls in this period."}
        />
      )}
      <ReportTable
        title={open ? `${open.name} failures` : "Recent failures"}
        description="The same failure within an hour is shown once, with how many times it happened"
        columns={failureColumns}
        rows={open ? view.failures.filter((f) => f.service === open.id) : view.failures}
        rowKey={(f) => f.id}
        noun="failures"
        initialSort={{ key: "at", dir: "desc" }}
        empty="No failures in this period."
      />
      </div>
    </div>
  );
}

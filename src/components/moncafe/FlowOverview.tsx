"use client";
// A Mon' Cafe agent's Overview and Runs tabs (/agent?id=channel-pnl[&tab=runs], or flow:<uuid>), under the shared
// ElevenLabs-style AgentHeader (Agents / name, status, actions, tabs).
//  Overview — who it is and what it does, one setup line, a few totals, "How it works" as plain-English steps
//             beside the latest runs.
//  Runs     — every run; opening one tells its story step by step (Readable.tsx), and "Show on canvas" opens
//             it on the Workflow tab.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BellRing, CalendarClock, Check, ChevronDown, CircleAlert, Clock, LayoutDashboard, Loader, MessageCircle, Minus, Plug, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { Toast } from "@/components/ui/Toast";
import type { Workflow } from "@/lib/mvp3/workflows";
import { AgentAvatar } from "@/components/mvp3/AgentAvatar";
import { bodyRow, cellPad, headRow } from "@/components/mvp3/tableParts";
import { inset } from "@/components/mvp3/pageParts";
import { mc, stillGoing, useMc, useTimezone } from "@/lib/moncafe/client";
import { nextDue, tzName, tzOr } from "@/lib/moncafe/time";
import { DASHBOARDS, accessSummary, reachLine } from "@/lib/moncafe/access";
import { TEMPLATES, checkWords, onlyIf, toSteps, type FlowView, type RunView, type Step, type StepRun } from "@/lib/moncafe/pieces";
import { opFor, pieceFor } from "@/lib/moncafe/customer";
import { levels } from "@/lib/moncafe/graph";
import { SetupNotice, ago } from "./parts";
import { AgentHeader } from "./AgentHeader";
import { usePlace } from "./place";
import { AgentActions, AgentStatus } from "./builder/AgentActions";
import { PieceLogo } from "./builder/ui";
import { FileWaitNotice, fileWaitOf, useFileChat } from "./FileWaitNotice";
import { Readable, plainBlurb } from "./builder/Readable";

const card = "rounded-large border border-(--color-border-default) bg-(--color-background-secondary) shadow-[0_1px_2px_rgb(0_0_0/0.04)]";
const STARTED: Record<string, string> = { manual: "Run by hand", schedule: "On schedule", telegram: "From a Telegram message", settings: "After a cost change" };
const took = (r: RunView) => {
  if (!r.finished_at) return "";
  const s = (Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.round(s / 60)} min`;
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function FlowOverview({ flowId, agentId, w, tab = "overview" }: { flowId: string; agentId: string; w?: Workflow | null; tab?: "overview" | "runs" }) {
  const flow = useMc(() => mc.flow(flowId), flowId);
  if (flow.error) return <SetupNotice className="m-6" error={flow.error.message} />;
  if (!flow.data)
    return (
      <div className="grid flex-1 place-items-center">
        <Loader className="size-6 animate-spin text-(--color-text-tertiary)" />
      </div>
    );
  return <Overview initial={flow.data} agentId={agentId} w={w} tab={tab} />;
}

function Overview({ initial, agentId, w, tab }: { initial: FlowView; agentId: string; w?: Workflow | null; tab: "overview" | "runs" }) {
  const [flow, setFlow] = useState(initial);
  const place = usePlace();
  const runs = useMc(() => mc.runs(flow.id), flow.id);
  const fileChat = useFileChat(agentId);
  const [open, setOpen] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const tz = useTimezone();
  const steps = useMemo(() => toSteps(flow.state?.published ?? flow.definition), [flow]);
  // Steps that run at the same time (graph.ts) read as one stage: "Then, at the same time: …".
  const stages = useMemo(() => {
    const cols: number[][] = [];
    levels(steps).forEach((l, i) => (cols[l] ??= []).push(i));
    return cols.filter(Boolean);
  }, [steps]);
  const template = TEMPLATES.find((t) => t.skillId === (flow.state?.skillId ?? flow.state?.copyOf?.skillId)) ?? TEMPLATES.find((t) => t.name === flow.name);
  // A customer's workflow is theirs to change, so a ready-made one's description would soon be wrong.
  const about = place.customer ? "" : (w?.overview ?? (template ? plainBlurb(template.blurb) : "A Mon' Cafe agent."));
  // Failures go to Telegram only, and a customer may not have connected it.
  const conns = useMc(() => (place.customer ? mc.connections() : Promise.resolve([])), "bots");
  const alerts = !place.customer || !!conns.data?.some((c) => c.piece === "telegram-bot" && c.meta.defaultChatId);
  const list = runs.data ?? [];
  // A run waiting on people: refresh every few seconds so it moves on as they answer.
  const going = runs.data;
  const watching = list.some(stillGoing);
  const setRuns = runs.setData;
  useEffect(() => {
    if (!watching || !going) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void mc.refreshRuns(going).then(setRuns, () => {});
    }, 3000);
    return () => clearInterval(t);
  }, [watching, going, setRuns]);

  // Setup, in one line: when it runs, what it reads, who it reaches (lib/moncafe/access), what happens if it fails.
  const def = flow.state?.published ?? flow.definition;
  const reads = accessSummary(def).reads;
  const reach = reachLine(def);
  const dash = flow.state?.dashboard;

  const week = list.filter((r) => now - Date.parse(r.started_at) < 7 * 864e5);
  // Runs still going or waiting on people haven't worked or failed yet: they don't count against it.
  const done = list.filter((r) => r.status === "succeeded" || r.status === "failed");
  const ok = done.filter((r) => r.status === "succeeded").length;
  const waiting = list.length - done.length;
  const totals = [
    { label: "Next run", text: nextRunText(flow, steps[0], now, tz) },
    { label: "Runs this week", text: String(week.length) },
    { label: "Worked", text: done.length ? `${Math.round((ok / done.length) * 100)}%` : "–", tone: done.length && ok === done.length ? "success" : undefined, sub: waiting ? `${waiting} still going` : undefined },
    { label: "Last run", text: list[0] ? ago(list[0].started_at) : "Not yet" },
  ];

  const onRan = (r: RunView) => {
    runs.setData((l) => [r, ...(l ?? [])]);
    // Paused for the owner's file: straight to the chat that asks for it.
    if (fileChat(r)) return;
    setOpen(r.id);
    setToast(r.status === "succeeded" ? "Done. See how it went below" : r.status === "paused" ? "It's waiting on someone. See where below" : "It didn't finish. See which step stopped below");
  };
  const onRestored = (f: FlowView, n: number) => {
    setFlow(f);
    setToast(`Version ${n} is your draft now. Check it on Workflow, then Publish to run it`);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AgentHeader
        agentId={agentId}
        tab={tab}
        runs={runs.data?.length}
        title={w?.title ?? flow.name}
        status={<AgentStatus flow={flow} draft={flow.definition} />}
        actions={<AgentActions flow={flow} draft={flow.definition} setFlow={setFlow} onRan={onRan} onRestored={onRestored} toast={setToast} />}
      />
    <div id="agent-panel" role="tabpanel" className="min-h-0 flex-1 overflow-y-auto bg-(--color-background-primary)">
      {list[0] && fileWaitOf(list[0]) && (
        <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 sm:px-6">
          <FileWaitNotice run={list[0]} kind={fileWaitOf(list[0])!} agentId={agentId} />
        </div>
      )}
      {tab === "runs" ? (
        <div className="mx-auto w-full max-w-[1100px] space-y-3 px-4 py-6 sm:px-6">
          {runList(list.length, true)}
        </div>
      ) : (
      <div className="mx-auto w-full max-w-[1100px] space-y-8 px-4 py-6 sm:px-6">
        <header className="space-y-4">
          <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
            {w?.agent ? <AgentAvatar agent={w.agent} size={44} /> : <PieceLogo piece={steps[1]?.piece ?? "korefi"} size={44} />}
            <div className="min-w-0 flex-1 basis-64">
              <h1 className="truncate text-subtitle-lg font-medium text-(--color-text-primary)">{w?.title ?? flow.name}</h1>
              {about && <p className="mt-1 max-w-[720px] text-body-md text-(--color-text-secondary)">{about}</p>}
            </div>
          </div>

          <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-body-sm text-(--color-text-secondary)">
            <li className="inline-flex items-center gap-1.5">
              {steps[0]?.piece === "telegram-bot" ? <MessageCircle className="size-4 text-(--color-primary)" aria-hidden /> : <CalendarClock className="size-4 text-(--color-primary)" aria-hidden />}
              {steps[0]?.displayName ?? "Runs when you ask"}
            </li>
            {reads.length > 0 && (
              <li className="inline-flex items-center gap-1.5" title={reads.length > 3 ? `Reads ${reads.join(", ")}` : undefined}>
                <Plug className="size-4 text-(--color-primary)" aria-hidden />
                Reads {reads.length > 3 ? `${reads.slice(0, 3).join(", ")} and ${reads.length - 3} more` : reads.join(", ")}
              </li>
            )}
            {reach && (
              <li className="inline-flex items-center gap-1.5">
                <Send className="size-4 text-(--color-primary)" aria-hidden />
                {reach}
              </li>
            )}
            {flow.state?.published && alerts && (
              <li className="inline-flex items-center gap-1.5">
                <BellRing className="size-4 text-(--color-primary)" aria-hidden />
                Tells you on Telegram if a run fails
              </li>
            )}
          </ul>
        </header>

        <dl className="grid divide-y divide-(--color-border-default) overflow-hidden rounded-large border border-(--color-border-default) bg-(--color-background-secondary) sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {totals.map((t) => (
            <div key={t.label} className="px-4 py-3.5">
              <dt className="text-body-sm text-(--color-text-secondary)">{t.label}</dt>
              <dd className={cn("mt-0.5 text-subtitle-lg font-medium tabular-nums", t.tone === "success" ? "text-(--color-text-success)" : "text-(--color-text-primary)")}>{t.text}</dd>
              {t.sub && <dd className="text-body-sm text-(--color-text-secondary)">{t.sub}</dd>}
            </div>
          ))}
        </dl>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <section aria-labelledby="how-h" className={cn(card, "rounded-[16px] p-5")}>
            <div className="flex items-center gap-2">
              <h2 id="how-h" className="flex-1 text-subtitle-sm font-medium text-(--color-text-primary)">
                How it works
              </h2>
              <Link href={place.agent(agentId, "&tab=workflow")} className="text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline">
                Open the canvas
              </Link>
            </div>
            <ol className="mt-4">
              {stages.map((g, gi) => (
                <HowStage key={g[0]} steps={g.map((i) => steps[i])} first={gi === 0} last={gi === stages.length - 1} />
              ))}
            </ol>
          </section>

          <div className="space-y-6">
          {dash && (
            <section aria-label="Dashboard" className={cn(card, "flex items-start gap-3 p-4")}>
              <span className="grid size-9 shrink-0 place-items-center rounded-medium bg-(--color-neutral-lightest)">
                <LayoutDashboard className="size-4 text-(--color-primary)" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body-md font-medium text-(--color-text-primary)">{DASHBOARDS[dash.id] ?? "Its"} dashboard</span>
                <span className="block text-body-sm text-(--color-text-secondary)">
                  Updated {ago(dash.updatedAt)}
                  {dash.pinned ? " · Pinned in the sidebar" : ""}
                </span>
                {dash.note && <span className="mt-1.5 line-clamp-2 block text-body-sm text-(--color-text-secondary)">{dash.note}</span>}
              </span>
              <Link href={`/dashboard?id=${dash.id}`} className="inline-flex shrink-0 items-center gap-1 text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline">
                Open <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </section>
          )}
          <section aria-labelledby="runs-h" className={cn(card, "overflow-hidden")}>
            <div className="flex items-baseline gap-2 border-b border-(--color-border-default) px-6 py-4">
              <h2 id="runs-h" className="flex-1 text-subtitle-sm font-medium text-(--color-text-primary)">
                Latest runs
              </h2>
              {list.length > 5 && (
                <Link href={place.agent(agentId, "&tab=runs")} className="inline-flex items-center gap-1 text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline">
                  All {list.length} runs <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              )}
            </div>
            {runList(5, false)}
          </section>
          </div>
        </div>
      </div>
      )}
    </div>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );

  /** The runs as a small table. `full` (the Runs tab): its own card, plus how each run started and how long it took. */
  function runList(n: number, full: boolean) {
    const box = full ? card : "";
    return runs.error ? (
      <SetupNotice className={full ? undefined : "m-4"} error={runs.error.message} />
    ) : !runs.data ? (
      <div className={cn(box, "grid h-32 place-items-center")}>
        <Loader className="size-5 animate-spin text-(--color-text-tertiary)" />
      </div>
    ) : !list.length ? (
      <p className={cn(box, "px-4 py-8 text-center text-body-md text-(--color-text-secondary)")}>No runs yet. Press {place.customer ? "Test" : "Run now"} to try it.</p>
    ) : (
      <div className={cn(box, "overflow-hidden")}>
        <table className="w-full table-fixed border-collapse text-body-md">
          <thead>
            <tr className={cn(headRow, "text-left")}>
              <th scope="col" className={cn(cellPad, "pl-6 font-normal")}>Result</th>
              {full && <th scope="col" className={cn(cellPad, "hidden w-[190px] font-normal md:table-cell")}>Started</th>}
              <th scope="col" className={cn(cellPad, "w-[120px] font-normal sm:w-[190px]")}>Date</th>
              {full && <th scope="col" className={cn(cellPad, "hidden w-[90px] text-right font-normal sm:table-cell")}>Took</th>}
              <th scope="col" className="w-12">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, n).map((r) => (
              <RunRow key={r.id} full={full} run={r} steps={steps} canvasHref={place.agent(agentId, `&tab=workflow&run=${r.id}`)} open={open === r.id} onToggle={() => setOpen((o) => (o === r.id ? null : r.id))} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }
}

/** "Thu 8:00 AM" (or "Dec 18, 8:00 AM" further out) for timed schedules; what starts it otherwise. */
function nextRunText(flow: FlowView, trigger: Step | undefined, now: number, tz: string) {
  if (!flow.state?.published) return "Not set up";
  if (!flow.enabled) return "Paused";
  if (!trigger) return "–";
  if (trigger.piece === "schedule") {
    if (trigger.op === "every_x_minutes") return `Every ${Number(trigger.input.minutes) || 5} min`;
    const t = nextDue(trigger.op, trigger.input, new Date(now), tzOr(tz));
    if (t === null) return "–";
    const soon = t - now < 6 * 864e5;
    return new Date(t).toLocaleString("en-US", { timeZone: tzOr(tz), ...(soon ? { weekday: "short" } : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" });
  }
  return trigger.piece === "telegram-bot" ? "On a message" : trigger.op === "new_file" ? "When a file arrives" : trigger.op === "threshold" ? "When the line is crossed" : trigger.op === "webhook" ? "On a web request" : "When you run it";
}

/** One stage of "How it works": a step as a sentence on a thin line, or several that run at the same time. */
function HowStage({ steps, first, last }: { steps: Step[]; first: boolean; last: boolean }) {
  const { customer } = usePlace();
  const lead = first ? "When" : steps.length > 1 ? "Then, at the same time" : "Then";
  const tz = useTimezone();
  const timed = first && steps[0].piece === "schedule" && steps[0].op !== "every_x_minutes";
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!last && <span aria-hidden className="absolute top-8 bottom-1 left-[13px] w-px bg-(--color-border-default)" />}
      <PieceLogo piece={steps[0].piece} size={28} />
      <div className="min-w-0 flex-1 pt-0.5">
        {steps.length === 1 ? (
          <>
            <p className="text-body-md font-medium text-(--color-text-primary)">
              <span className="mr-1.5 text-(--color-text-tertiary)">{lead}</span>
              {steps[0].displayName}
              {timed && <span className="font-normal text-(--color-text-secondary)"> ({tzName(tz)})</span>}
            </p>
            <p className="mt-0.5 line-clamp-2 text-body-sm text-(--color-text-secondary)">{blurbOf(steps[0], first, customer)}</p>
          </>
        ) : (
          <>
            <p className="text-body-md text-(--color-text-tertiary)">{lead}</p>
            <ul className="mt-1.5 space-y-1.5">
              {steps.map((s) => (
                <li key={s.name} className="flex items-start gap-2">
                  <PieceLogo piece={s.piece} size={20} />
                  <span className="min-w-0">
                    <span className="block text-body-md font-medium text-(--color-text-primary)">{s.displayName}</span>
                    <span className="line-clamp-1 block text-body-sm text-(--color-text-secondary)">{blurbOf(s, false, customer)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </li>
  );
}

const blurbOf = (s: Step, trigger: boolean, customer: boolean) => {
  const op = opFor(customer, s.piece, s.op, trigger);
  const c = onlyIf(s.input);
  // A step with a check reads as its condition first ("Only if the answer is “Approve”.").
  const when = c ? `Only if ${/\['answer'\]/.test(String(c.value)) ? "the answer" : "a value from an earlier step"} ${checkWords(c)}. ` : "";
  return `${when}${op ? plainBlurb(op.blurb) : pieceFor(customer, s.piece)?.title ?? ""}`;
};

const ICON = { succeeded: Check, failed: CircleAlert, skipped: Minus, running: Loader, paused: Clock, waiting: Clock } as const;
const waitTone = "bg-(--color-warning-lightest) text-(--color-warning-darkest)";
const TONE = { succeeded: "bg-(--color-success-lightest) text-(--color-text-success)", failed: "bg-(--color-danger-lightest) text-(--color-text-danger)", skipped: "bg-(--color-neutral-lightest) text-(--color-text-tertiary)", running: "bg-(--color-neutral-lightest) text-(--color-text-secondary)", paused: waitTone, waiting: waitTone } as const;

function StatusDot({ status, size = 24 }: { status: keyof typeof ICON; size?: number }) {
  const Icon = ICON[status];
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-circle", TONE[status])} style={{ width: size, height: size }}>
      <Icon className={cn("size-3.5", status === "running" && "animate-spin")} />
    </span>
  );
}

const RUN_DOT = { succeeded: "bg-(--color-text-success)", failed: "bg-(--color-text-danger)", running: "bg-(--color-text-tertiary)", paused: "bg-(--color-warning-default)" } as const;

/** The dashboard a run updated (its Update Dashboard step worked), else nothing. */
function dashboardOf(run: RunView, steps: Step[]): string | undefined {
  const done = run.steps.find((r) => r.status === "succeeded" && steps.find((s) => s.name === r.name)?.op === "update_dashboard");
  if (!done) return undefined;
  const id = String(done.input?.dashboard ?? steps.find((s) => s.name === done.name)?.input.dashboard ?? "");
  return id ? `/dashboard?id=dash-${id}` : undefined;
}

/** A run, closed: how it went and when. Open: each step in order, and what it came back with. */
function RunRow({ run, steps, canvasHref, open, onToggle, full }: { run: RunView; steps: Step[]; canvasHref: string; open: boolean; onToggle: () => void; full: boolean }) {
  const [step, setStep] = useState<string | null>(null);
  const failed = run.steps.find((s) => s.status === "failed");
  const headline = run.status === "running" ? "Running…" : run.status === "paused" ? `Waiting at “${run.steps.find((s) => s.status === "waiting")?.title ?? "a step"}”` : run.status === "succeeded" ? "Worked" : `Stopped at “${failed?.title ?? "a step"}”`;
  const started = STARTED[run.trigger] ?? run.trigger;
  const time = took(run);
  // A run that updated a dashboard opens it; the chevron still shows its steps.
  const dashHref = dashboardOf(run, steps);
  const router = useRouter();
  const look = cn("flex w-full min-w-0 items-center gap-2 text-left", inset, run.status === "failed" ? "text-(--color-text-danger)" : "text-(--color-text-primary)");
  const summary = (
    <>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-circle", RUN_DOT[run.status])} />
      <span className="truncate">{headline}</span>
    </>
  );
  const chevron = <ChevronDown className={cn("mx-auto size-4 text-(--color-text-tertiary) transition-transform", open && "rotate-180")} aria-hidden />;
  return (
    <>
      {/* The whole row opens it; the link or button inside is for the keyboard and screen readers. */}
      <tr onClick={dashHref ? () => router.push(dashHref) : onToggle} className={cn(bodyRow, "cursor-pointer text-(--color-text-secondary) transition-colors hover:bg-(--color-neutral-lightest)", open && "bg-(--color-neutral-lightest)")}>
        <td className={cn(cellPad, "pl-6")}>
          {dashHref ? (
            <Link href={dashHref} onClick={(e) => e.stopPropagation()} title={`${headline}. Open the dashboard`} className={look}>
              {summary}
            </Link>
          ) : (
            <button type="button" aria-expanded={open} title={headline} className={look}>
              {summary}
            </button>
          )}
        </td>
        {full && <td className={cn(cellPad, "hidden truncate md:table-cell")}>{started}</td>}
        <td title={when(run.started_at)} className={cn(cellPad, "truncate tabular-nums")}>
          {when(run.started_at)}
        </td>
        {full && <td className={cn(cellPad, "hidden text-right tabular-nums sm:table-cell")}>{time || "–"}</td>}
        <td>
          {dashHref ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggle();
              }}
              aria-expanded={open}
              aria-label={open ? "Hide the steps" : "Show the steps"}
              className={cn("grid h-11 w-full place-items-center", inset)}
            >
              {chevron}
            </button>
          ) : (
            chevron
          )}
        </td>
      </tr>
      {open && (
        <tr className="border-b border-(--color-border-default) last:border-b-0">
        <td colSpan={full ? 5 : 3} className="bg-(--color-background-primary) px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-3 px-2 text-body-sm text-(--color-text-secondary)">
            <span>
              {started}
              {time && ` · took ${time}`}
            </span>
            <Link href={canvasHref} className="inline-flex items-center gap-1 text-(--color-text-clickable) underline-offset-2 hover:underline">
              Show on canvas <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
          {run.error && <p className="mb-3 rounded-medium bg-(--color-danger-lightest) p-3 text-body-md text-(--color-text-danger)">{run.error}</p>}
          <ol className="space-y-1">
            {run.steps.map((s, i) => (
              <RunStep key={s.name} result={s} index={i} steps={steps} open={step === s.name} onToggle={() => setStep((x) => (x === s.name ? null : s.name))} />
            ))}
          </ol>
        </td>
        </tr>
      )}
    </>
  );
}

function RunStep({ result, index, steps, open, onToggle }: { result: StepRun; index: number; steps: Step[]; open: boolean; onToggle: () => void }) {
  const def = steps.find((s) => s.name === result.name);
  const hasOutput = result.output !== undefined || !!result.error;
  return (
    <li className={cn("rounded-medium", open && "bg-(--color-background-secondary) shadow-[0_1px_2px_rgb(0_0_0/0.04)]")}>
      <button type="button" onClick={onToggle} disabled={!hasOutput} aria-expanded={open} className="flex w-full items-center gap-2.5 rounded-medium px-2 py-1.5 text-left enabled:hover:bg-(--color-background-secondary)">
        <StatusDot status={result.status} size={20} />
        {def && <PieceLogo piece={def.piece} size={20} />}
        <span className="min-w-0 flex-1 truncate text-body-md text-(--color-text-primary)">
          {index + 1}. {def?.displayName ?? result.title}
        </span>
        <span className="shrink-0 text-body-sm text-(--color-text-tertiary)">{result.status === "skipped" ? "Skipped" : result.status === "waiting" ? "Waiting" : result.ms < 1000 ? `${result.ms} ms` : `${(result.ms / 1000).toFixed(1)} s`}</span>
      </button>
      {open && (
        <div className="px-3 pt-1 pb-3">
          {result.error ? <p className="rounded-medium bg-(--color-danger-lightest) p-3 text-body-md text-(--color-text-danger)">{result.error}</p> : <Readable value={result.output} steps={steps} />}
        </div>
      )}
    </li>
  );
}


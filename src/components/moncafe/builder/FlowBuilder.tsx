"use client";
// A Mon' Cafe agent's Workflow tab (the engine is docs/moncafe-automations.md), after ElevenLabs' agent
// workflow and Flows canvas (Mobbin), built from KoreFi's components:
//  header  — Agents / name ▾ (rename, delete), status, Saved; "Runs on its own", Test run, Publish.
//  canvas  — the steps as nodes showing what each last made, each with its own Run (Canvas.tsx).
//  panel   — the selected step's settings on the right (StepPanel.tsx), or "Change with Kori" (EditChat.tsx).
// Edits save to the draft automatically; only Publish changes what runs on its own. ?run=<id> shows that run
// on the canvas (from the Runs tab).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Info, MessageSquare, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Toast } from "@/components/ui/Toast";
import { useAgentsIfAny } from "@/components/mvp3/AgentsProvider";
import { mc, stillGoing, useMc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { defaultsFor, fromSteps, sameFlow, withTemplateNotes, toSteps, type FlowDefinition, type FlowView, type Op, type Piece, type RunView, type Step } from "@/lib/moncafe/pieces";
import { SetupNotice, ago } from "../parts";
import { AgentHeader } from "../AgentHeader";
import { AgentLoading, PanelMove } from "../AgentPanel";
import { usePlace } from "../place";
import { FollowUps } from "./FollowUps";
import { Canvas, type NodeState } from "./Canvas";
import { PiecePicker } from "./PiecePicker";
import { EditChat } from "./EditChat";
import { StepPanel } from "./StepPanel";
import { AgentActions, AgentStatus } from "./AgentActions";
import { pendingApproval } from "@/lib/moncafe/access";
import { FileWaitNotice, fileWaitOf, useFileChat } from "../FileWaitNotice";

type Props = { flowId: string; agentId: string; title?: string; runId?: string | null };

export function FlowBuilder({ flowId, agentId, title, runId }: Props) {
  const flow = useMc(() => mc.flow(flowId), flowId, `flow:${flowId}`);
  const me = useMe();
  if (flow.error) return <SetupNotice className="m-6" error={flow.error.message} />;
  if (!flow.data || !me) return <AgentLoading tab="workflow" title={title} />;
  return <Builder key={flow.data.id} canEdit={allows(me, "editor")} initial={flow.data} remember={flow.setData} agentId={agentId} title={title} runId={runId ?? null} />;
}

type Picker = { anchor: DOMRect; after: number; replace?: boolean } | null;
type Tested = Record<string, { output?: unknown; error?: string; at: number; ms?: number }>;

function Builder({ initial, remember, canEdit, agentId, title, runId }: { initial: FlowView; /** Tells the other tabs. */ remember: (next: (f: FlowView | null) => FlowView | null) => void; /** False for viewers: everything shows, nothing changes. */ canEdit: boolean; agentId: string; title?: string; runId: string | null }) {
  const router = useRouter();
  const place = usePlace();
  const fileChat = useFileChat(agentId);
  const id = initial.id;
  const [flow, setFlowState] = useState(initial);
  // Saves go one at a time, each on top of the last, so the server can tell someone else's change from our own.
  const base = useRef(initial.updated_at);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const setFlow = useCallback((f: FlowView) => {
    base.current = f.updated_at;
    setFlowState(f);
    remember(() => f);
  }, [remember]);
  const saveDraft = useCallback(
    (patch: { name: string; definition: FlowDefinition }) => {
      const next = queue.current.then(async () => setFlow(await mc.saveFlow(id, { ...patch, base: base.current })));
      queue.current = next.catch(() => {});
      return next;
    },
    [id, setFlow],
  );
  const [name, setName] = useState(initial.name);
  const [steps, setSteps] = useState<Step[]>(() => toSteps(initial.definition));
  const [sel, setSel] = useState<number | null>(null);
  const [panel, setPanel] = useState(false);
  const [chat, setChat] = useState(false);
  // One side panel at a time: Kori's covers this page's own, which wait until it's closed.
  const agents = useAgentsIfAny();
  const kori = !!agents?.kori;
  const [picker, setPicker] = useState<Picker>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<number | null>(null);
  const [tested, setTested] = useState<Tested>({});
  const [samples, setSamples] = useState<Record<string, unknown>>(initial.state?.samples ?? {});
  const [viewing, setViewing] = useState<RunView | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const conns = useMc(() => mc.connections(), "", "connections");
  const runs = useMc(() => mc.runs(id), id, `runs:${id}`);

  // ?run=<id>: show that run on the canvas once the runs load.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !runId || !runs.data) return;
    opened.current = true;
    const r = runs.data.find((x) => x.id === runId);
    if (r) setViewing(r);
  }, [runId, runs.data]);

  // A run waiting on people (a paused Auto ordering run): fetch the runs every few seconds so the nodes move on as
  // staff reply and managers approve.
  const list = runs.data;
  const watching = !!list?.some(stillGoing);
  const setRuns = runs.setData;
  useEffect(() => {
    if (!watching || !list) return;
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const update = await mc.refreshRuns(list).catch(() => null);
      if (!update) return;
      setRuns(update);
      setViewing((v) => (v ? (update([v])?.[0] ?? v) : v));
    }, 3000);
    return () => clearInterval(t);
  }, [watching, list, setRuns]);

  // Autosave the draft (debounced).
  // Only when something changed: compared with what was last saved, so opening the tab doesn't save.
  const lastSaved = useRef(JSON.stringify({ name: initial.name, definition: fromSteps(toSteps(initial.definition)) }));
  const unsaved = useRef<(() => void) | null>(null);
  useEffect(() => {
    const now = JSON.stringify({ name, definition: fromSteps(steps) });
    if (now === lastSaved.current) return;
    lastSaved.current = now;
    setSaving(true);
    unsaved.current = () => void saveDraft({ name, definition: fromSteps(steps) }).catch(() => {});
    const t = setTimeout(async () => {
      unsaved.current = null;
      try {
        await saveDraft({ name, definition: fromSteps(steps) });
      } catch (e) {
        setToast(e instanceof Error ? e.message : String(e));
      } finally {
        setSaving(false);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [steps, name, saveDraft]);
  // Changing tab straight after an edit saves it now.
  useEffect(() => () => unsaved.current?.(), []);
  // Opened from memory, and a newer one has come since (a save from the last visit, or someone else's): take it, unless
  // there are edits here.
  useEffect(() => {
    if (Date.parse(initial.updated_at) <= Date.parse(base.current) || JSON.stringify({ name, definition: fromSteps(steps) }) !== JSON.stringify({ name: flow.name, definition: fromSteps(toSteps(flow.definition)) })) return;
    const next = toSteps(initial.definition);
    lastSaved.current = JSON.stringify({ name: initial.name, definition: fromSteps(next) });
    base.current = initial.updated_at;
    setFlowState(initial);
    setName(initial.name);
    setSteps(next);
  }, [initial, flow, name, steps]);

  const draft = fromSteps(steps);
  const agentSkill = flow.state?.skillId ?? flow.state?.copyOf?.skillId;
  // Purpose lines and stages from the agent's template, for steps saved before they had their own (display only).
  const shown = useMemo(() => withTemplateNotes(steps, agentSkill), [steps, agentSkill]);
  const saveLayout = useCallback((layout: Record<string, { x: number; y: number }>) => {
    if (!canEdit) return;
    remember((f) => f && { ...f, state: { ...f.state, layout } });
    void mc.saveFlow(id, { layout }).catch(() => {});
  }, [id, canEdit, remember]);
  const unpublished = !sameFlow(flow.state?.published, draft);
  // Steps that send to someone and aren't approved as they are now (Canvas tag, step panel).
  const pendingNames = new Set(pendingApproval(flow.state, draft).map((s) => s.name));

  const edit = (fn: (s: Step[]) => Step[]) => {
    if (!canEdit) return;
    setViewing(null);
    setSteps(fn);
  };
  const select = (i: number | null) => {
    setSel(i);
    setPanel(i !== null);
    if (i !== null) agents?.closeKori();
  };
  const insert = (after: number, piece: Piece, op: Op) => {
    const step: Step = { name: `new_${Date.now()}`, displayName: op.title, piece: piece.name, op: op.name, input: defaultsFor(op) };
    edit((l) => [...l.slice(0, after + 1), step, ...l.slice(after + 1)]);
    select(after + 1);
  };
  const pick = (piece: Piece, op: Op) => {
    if (!picker) return;
    if (picker.replace) {
      const step: Step = { name: steps[picker.after].name, displayName: op.title, piece: piece.name, op: op.name, input: defaultsFor(op) };
      edit((l) => l.map((s, i) => (i === picker.after ? step : s)));
      select(picker.after);
    } else insert(picker.after, piece, op);
    setPicker(null);
  };

  const flush = () => saveDraft({ name, definition: fromSteps(steps) });
  const fail = (e: unknown) => setToast(e instanceof Error ? e.message : String(e));

  const onRestored = (f: FlowView, n: number) => {
    setViewing(null);
    setFlow(f);
    setSteps(toSteps(f.definition));
    select(null);
    setToast(`Version ${n} is your draft now. Publish to run it`);
  };
  const onRan = (r: RunView) => {
    runs.setData((l) => [r, ...(l ?? [])]);
    // Paused for the owner's file: straight to the chat that asks for it.
    if (fileChat(r)) return;
    setTested({});
    setViewing(r);
    setSamples(Object.fromEntries(r.steps.filter((s) => s.output !== undefined).map((s) => [s.name, s.output])));
    setToast(r.status === "succeeded" ? "Run worked. Each step shows what it made" : r.status === "paused" ? `Run is waiting at “${r.steps.find((s) => s.status === "waiting")?.title}”. The canvas updates as people answer` : `Run stopped: ${r.error}`);
  };

  const runStep = useCallback(
    async (i: number) => {
      const stepName = i === 0 ? "trigger" : `step_${i}`;
      setViewing(null);
      setTesting(i);
      try {
        const r = await mc.testStep(id, fromSteps(steps), stepName);
        setSamples((s) => ({ ...s, ...r.samples }));
        setTested((t) => ({ ...t, [steps[i].name]: { output: r.step.output, error: r.step.error, at: Date.now(), ms: r.step.ms } }));
      } catch (e) {
        setTested((t) => ({ ...t, [steps[i].name]: { error: e instanceof Error ? e.message : String(e), at: Date.now() } }));
      } finally {
        setTesting(null);
      }
    },
    [id, steps],
  );
  const remove = async () => {
    try {
      await mc.deleteFlow(id);
      router.push(place.home);
    } catch (e) {
      fail(e);
    }
  };

  // A run waiting for the owner's file: the notice to send it in chat.
  const fileRun = viewing ?? runs.data?.[0] ?? null;
  const fileKind = fileWaitOf(fileRun);

  // What each node shows: the run being viewed; else this session's tries; else the latest run; else samples.
  const latest = runs.data?.[0];
  const nodes = useMemo(() => {
    const out: Record<string, NodeState> = {};
    steps.forEach((s, i) => {
      const ref = i === 0 ? "trigger" : `step_${i}`;
      const fromRun = (r?: RunView | null) => r?.steps.find((x) => x.name === ref);
      if (viewing) {
        const r = fromRun(viewing);
        // A paused run hasn't reached the nodes after the one it waits on.
        out[s.name] = r ? { output: r.output, error: r.error, status: r.status, ms: r.ms, note: r.note } : viewing.status === "paused" ? {} : { status: "skipped" };
        return;
      }
      const t = tested[s.name];
      if (t) {
        out[s.name] = { output: t.output, error: t.error, status: t.error ? "failed" : "succeeded", ms: t.ms };
        return;
      }
      const r = fromRun(latest);
      if (r && r.output !== undefined) out[s.name] = { output: r.output, status: r.status, ms: r.ms };
      else if (r?.note) out[s.name] = { status: r.status, note: r.note };
      else if (samples[ref] !== undefined) out[s.name] = { output: samples[ref] };
    });
    return out;
  }, [steps, viewing, tested, latest, samples]);

  const stepIndex = sel !== null ? Math.min(sel, steps.length - 1) : null;
  const runResult = viewing && stepIndex !== null ? viewing.steps.find((s) => s.name === (stepIndex === 0 ? "trigger" : `step_${stepIndex}`)) ?? null : null;

  const nameControl = !canEdit ? (title ?? name) : renaming ? (
    <input autoFocus defaultValue={name} aria-label="Agent name" onBlur={(e) => (setName(e.target.value.trim() || name), setRenaming(false))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="rounded-small border border-(--color-primary) px-1.5 py-0.5 outline-none" />
  ) : (
    <span className="relative inline-flex">
      <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="flex min-w-0 items-center gap-1 rounded-small px-1 hover:bg-(--color-neutral-lightest)">
        <span className="truncate">{title ?? name}</span>
        <ChevronDown className="size-4 shrink-0 text-(--color-text-secondary)" />
      </button>
      {menu && (
        <div role="menu" className="absolute top-8 left-0 z-30 w-44 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-1 font-normal shadow-[0_8px_24px_rgb(0_0_0/0.12)]" onMouseLeave={() => setMenu(false)}>
          <button type="button" role="menuitem" onClick={() => (setMenu(false), setRenaming(true))} className="flex w-full items-center gap-2 rounded-medium px-2.5 py-1.5 text-body-md hover:bg-(--color-neutral-lightest)">
            <Pencil className="size-4" /> Rename
          </button>
          {!flow.state?.skillId && (
            <button type="button" role="menuitem" onClick={remove} className="flex w-full items-center gap-2 rounded-medium px-2.5 py-1.5 text-body-md text-(--color-text-danger) hover:bg-(--color-neutral-lightest)">
              <Trash2 className="size-4" /> Delete
            </button>
          )}
        </div>
      )}
    </span>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AgentHeader
        tab="workflow"
        title={nameControl}
        status={<AgentStatus flow={flow} draft={draft} saving={saving} />}
        actions={<AgentActions flow={flow} draft={draft} setFlow={setFlow} save={flush} onRan={onRan} onRestored={onRestored} toast={setToast} />}
      />

      <PanelMove tab="workflow">
      <div id="agent-panel" role="tabpanel" className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <Canvas
            storageKey={`korefi.moncafe.canvas.v2.${id}`}
            steps={shown}
            layout={initial.state?.layout}
            onLayout={saveLayout}
            selected={panel ? stepIndex : null}
            onSelect={select}
            onOpenSettings={select}
            onAddOp={insert}
            onPickAt={(after, anchor) => setPicker({ anchor, after })}
            onDuplicate={(i) => edit((l) => [...l.slice(0, i + 1), { ...l[i], name: `new_${Date.now()}`, displayName: `${l[i].displayName} (copy)` }, ...l.slice(i + 1)])}
            onDelete={(i) => {
              edit((l) => l.filter((_, j) => j !== i));
              select(null);
            }}
            onRun={runStep}
            runningStep={testing}
            nodes={nodes}
            pending={pendingNames}
            readOnly={!!viewing || !canEdit}
            after={steps.some((s) => s.op === "build_schedule") ? <FollowUps /> : undefined}
            top={
              fileRun && fileKind ? (
                <FileWaitNotice run={fileRun} kind={fileKind} agentId={agentId} />
              ) : viewing ? (
                <Notice>
                  <span>
                    Showing the {viewing.trigger === "manual" ? "test run" : viewing.trigger === "settings" ? "run after a cost change" : `${viewing.trigger} run`} from {ago(viewing.started_at)}, {viewingVersion(viewing)}which {viewing.status === "failed" ? <span className="text-(--color-text-danger)">didn&apos;t finish</span> : viewing.status === "paused" ? <span className="text-(--color-warning-darkest)">is waiting at “{viewing.steps.find((x) => x.status === "waiting")?.title}”</span> : <span className="text-(--color-text-success)">worked</span>}.
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setViewing(null)}>
                    <X className="size-4" aria-hidden />
                    Back to editing
                  </Button>
                </Notice>
              ) : !canEdit ? (
                <Notice>
                  <Info className="size-4 shrink-0 text-(--color-text-secondary)" aria-hidden />
                  <span className="pr-2.5">You can look around but not change this agent. Ask an admin to make you a manager.</span>
                </Notice>
              ) : unpublished && !flow.state?.published ? (
                <Notice>
                  <Info className="size-4 shrink-0 text-(--color-text-secondary)" aria-hidden />
                  <span>Set up each step, press Run on it to check it, then Publish to let {place.customer ? "it" : "the agent"} run on its own.</span>
                </Notice>
              ) : null
            }
          />
          {canEdit && !kori && (!chat || panel) && (
            <Button
              variant="outline"
              onClick={() => {
                select(null);
                setChat(true);
              }}
              className="absolute top-3 left-3 z-10 bg-(--color-background-secondary)"
            >
              <MessageSquare className="size-4" aria-hidden />
              Change with Kori
            </Button>
          )}
          {picker && <PiecePicker anchor={picker.anchor} trigger={picker.replace ? picker.after === 0 : false} onPick={pick} onClose={() => setPicker(null)} />}
        </div>

        {canEdit && chat && !kori && <EditChat flowId={id} steps={steps} hidden={panel && stepIndex !== null} onApply={(next) => edit(() => next)} onClose={() => setChat(false)} />}
        {panel && !kori && stepIndex !== null && (
          <StepPanel
            key={`${stepIndex}-${steps[stepIndex].piece}-${steps[stepIndex].op}-${viewing?.id ?? ""}`}
            flowId={initial.id}
            steps={shown}
            index={stepIndex}
            conns={conns.data ?? []}
            onConnected={conns.reload}
            samples={samples}
            onChange={(s) => edit((l) => l.map((x, j) => (j === stepIndex ? s : x)))}
            onNav={select}
            onClose={() => select(null)}
            onTest={() => runStep(stepIndex)}
            testing={testing === stepIndex}
            tested={tested[steps[stepIndex].name] ?? null}
            result={viewing ? runResult ?? { name: "", title: "", status: "skipped", ms: 0 } : null}
            runSteps={viewing?.steps}
            locked={!canEdit}
            approval={pendingNames.has(steps[stepIndex].name) ? "pending" : "approved"}
          />
        )}
      </div>
      </PanelMove>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="flex max-w-[640px] items-center gap-2.5 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) py-1.5 pr-1.5 pl-4 text-body-md text-(--color-text-primary) shadow-[0_4px_16px_rgb(0_0_0/0.08)]">{children}</div>;
}

/** "ran version 3, " for the run banner, from the trigger's entry (engine startRun). */
function viewingVersion(run: RunView): string {
  const v = run.steps.find((s) => s.name === "trigger")?.version;
  return v === "draft" ? "ran your draft, " : typeof v === "number" ? `ran version ${v}, ` : "";
}

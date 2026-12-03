"use client";
// Mon' Cafe's flow builder: Activepieces' builder, reverse-engineered (docs/moncafe-automations.md).
//  top bar   — breadcrumb (Agents › name ▾ to rename or delete), Runs, and a status dot.
//  banner    — "You have unpublished changes" + Publish while the draft differs from what runs; otherwise
//              "Published" with the on/off switch.
//  canvas    — the steps (Canvas.tsx) with "Test Flow" above the trigger.
//  panel     — the selected step's settings (StepPanel.tsx) or Recent Runs (RunsPanel.tsx).
// Edits save to the draft automatically, as in Activepieces; only Publish changes what runs on its own.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, History, Info, Loader, Pencil, Play, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Toast } from "@/components/ui/Toast";
import { mc, useMc } from "@/lib/moncafe/client";
import { defaultsFor, fromSteps, missing, sameFlow, toSteps, type FlowView, type Op, type Piece, type RunView, type Step } from "@/lib/moncafe/pieces";
import { SetupNotice, ago } from "../parts";
import { Canvas } from "./Canvas";
import { PiecePicker } from "./PiecePicker";
import { RunsPanel } from "./RunsPanel";
import { StepPanel } from "./StepPanel";
import { AP, Toggle } from "./ui";

export function FlowBuilder({ flowId, backHref = "/agents", backLabel = "Agents" }: { flowId: string; backHref?: string; backLabel?: string }) {
  const flow = useMc(() => mc.flow(flowId), flowId);
  if (flow.error) return <SetupNotice className="m-6" error={flow.error.message} />;
  if (!flow.data)
    return (
      <div className="grid flex-1 place-items-center">
        <Loader className="size-6 animate-spin text-(--color-text-tertiary)" />
      </div>
    );
  return <Builder initial={flow.data} backHref={backHref} backLabel={backLabel} />;
}

type Picker = { anchor: DOMRect; after: number; replace?: boolean } | null;
type Tested = Record<string, { output?: unknown; error?: string; at: number }>;

function Builder({ initial, backHref, backLabel }: { initial: FlowView; backHref: string; backLabel: string }) {
  const router = useRouter();
  const id = initial.id;
  const [flow, setFlow] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [steps, setSteps] = useState<Step[]>(() => toSteps(initial.definition));
  const [sel, setSel] = useState<number | null>(null);
  const [panel, setPanel] = useState<"step" | "runs" | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<"publish" | "test" | null>(null);
  const [testingStep, setTestingStep] = useState(false);
  const [tested, setTested] = useState<Tested>({});
  const [samples, setSamples] = useState<Record<string, unknown>>(initial.state?.samples ?? {});
  const [viewing, setViewing] = useState<RunView | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const conns = useMc(() => mc.connections());
  const runs = useMc(() => mc.runs(id), id);

  // Autosave the draft (debounced), like Activepieces.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaving(true);
    const t = setTimeout(async () => {
      try {
        setFlow(await mc.saveFlow(id, { name, definition: fromSteps(steps) }));
      } catch (e) {
        setToast(e instanceof Error ? e.message : String(e));
      } finally {
        setSaving(false);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [steps, name, id]);

  const draft = fromSteps(steps);
  const unpublished = !sameFlow(flow.state?.published, draft);
  const incomplete = steps.filter((s, i) => missing(s, i === 0).length).length;
  const live = !!flow.state?.published && flow.enabled;

  const edit = (fn: (s: Step[]) => Step[]) => {
    setViewing(null);
    setSteps(fn);
  };
  const select = (i: number) => {
    setSel(i);
    setPanel("step");
  };

  const pick = (piece: Piece, op: Op) => {
    if (!picker) return;
    const step: Step = { name: `new_${Date.now()}`, displayName: op.title, piece: piece.name, op: op.name, input: defaultsFor(op) };
    if (picker.replace) {
      edit((l) => l.map((s, i) => (i === picker.after ? { ...step, name: s.name } : s)));
      select(picker.after);
    } else {
      edit((l) => [...l.slice(0, picker.after + 1), step, ...l.slice(picker.after + 1)]);
      select(picker.after + 1);
    }
    setPicker(null);
  };

  const flush = async () => setFlow(await mc.saveFlow(id, { name, definition: fromSteps(steps) }));

  const publish = async () => {
    setBusy("publish");
    try {
      await flush();
      setFlow(await mc.publish(id));
      setToast("Published. It runs on its own now");
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const toggle = async (on: boolean) => {
    try {
      setFlow(await mc.saveFlow(id, { enabled: on }));
      setToast(on ? "Flow is on" : "Flow is off");
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };
  const testFlow = async () => {
    setBusy("test");
    try {
      await flush();
      const r = await mc.runFlow(id);
      runs.setData((l) => [r, ...(l ?? [])]);
      setViewing(r);
      setPanel("runs");
      setSamples(Object.fromEntries(r.steps.filter((s) => s.output !== undefined).map((s) => [s.name, s.output])));
      setToast(r.status === "succeeded" ? "Test run succeeded" : `Test run failed: ${r.error}`);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const testStep = useCallback(async () => {
    if (sel === null) return;
    const name = sel === 0 ? "trigger" : `step_${sel}`;
    setTestingStep(true);
    try {
      const r = await mc.testStep(id, fromSteps(steps), name);
      setSamples((s) => ({ ...s, ...r.samples }));
      setTested((t) => ({ ...t, [steps[sel].name]: { output: r.step.output, error: r.step.error, at: Date.now() } }));
    } catch (e) {
      setTested((t) => ({ ...t, [steps[sel].name]: { error: e instanceof Error ? e.message : String(e), at: Date.now() } }));
    } finally {
      setTestingStep(false);
    }
  }, [id, sel, steps]);
  const remove = async () => {
    try {
      await mc.deleteFlow(id);
      router.push(backHref);
    } catch (e) {
      setToast(e instanceof Error ? e.message : String(e));
    }
  };

  const stepIndex = sel !== null ? Math.min(sel, steps.length - 1) : null;
  const runResult = viewing && stepIndex !== null ? viewing.steps.find((s) => s.name === (stepIndex === 0 ? "trigger" : `step_${stepIndex}`)) ?? null : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* top bar */}
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-(--color-border-default) px-4">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-body-lg">
          <Link href={backHref} className="text-(--color-text-secondary) hover:text-(--color-text-primary)">
            {backLabel}
          </Link>
          <ChevronRight className="size-4 shrink-0 text-(--color-text-tertiary)" aria-hidden />
          {renaming ? (
            <input autoFocus defaultValue={name} aria-label="Flow name" onBlur={(e) => (setName(e.target.value.trim() || name), setRenaming(false))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="rounded-small border border-[#6E41E2] px-1.5 py-0.5 outline-none" />
          ) : (
            <span className="relative">
              <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="flex min-w-0 items-center gap-1 rounded-small px-1 text-(--color-text-primary) hover:bg-(--color-neutral-lightest)">
                <span className="truncate">{name}</span>
                <ChevronDown className="size-4 shrink-0 text-(--color-text-secondary)" />
              </button>
              {menu && (
                <div role="menu" className="absolute top-8 left-0 z-30 w-44 rounded-large border border-(--color-border-default) bg-white p-1 shadow-[0_8px_24px_rgb(0_0_0/0.12)]" onMouseLeave={() => setMenu(false)}>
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
          )}
          <span className="ml-2 text-body-sm text-(--color-text-tertiary)">{saving ? "Saving…" : "Draft saved"}</span>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setPanel((p) => (p === "runs" ? null : "runs"))} className={cn("flex h-9 items-center gap-2 rounded-medium px-3 text-body-md hover:bg-(--color-neutral-lightest)", panel === "runs" && "bg-(--color-neutral-lightest)")}>
            <History className="size-4" aria-hidden /> Runs
          </button>
          <span className="ml-2 size-2 rounded-circle" title={live ? (unpublished ? "On · unpublished changes" : "On") : "Off"} style={{ background: live ? (unpublished ? "#F59E0B" : "#16A34A") : "var(--color-border-darker)" }} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <Canvas
            steps={steps}
            selected={panel === "step" ? stepIndex : null}
            onSelect={select}
            onAdd={(after, anchor) => setPicker({ anchor, after })}
            onReplace={(i, anchor) => setPicker({ anchor, after: i, replace: true })}
            onDuplicate={(i) => edit((l) => [...l.slice(0, i + 1), { ...l[i], name: `new_${Date.now()}`, displayName: `${l[i].displayName} (copy)` }, ...l.slice(i + 1)])}
            onDelete={(i) => {
              edit((l) => l.filter((_, j) => j !== i));
              setSel(null);
              setPanel(null);
            }}
            run={viewing?.steps ?? null}
            readOnly={!!viewing}
            top={
              <div className="pointer-events-none absolute inset-x-2 top-2 z-10 space-y-2">
                {viewing ? (
                  <Banner>
                    <Info className="size-4" aria-hidden />
                    <span className="flex-1">
                      Viewing a {viewing.trigger === "manual" ? "test run" : `${viewing.trigger} run`} from {ago(viewing.started_at)} · <span className={viewing.status === "failed" ? "text-(--color-text-danger)" : "text-[#16A34A]"}>{viewing.status}</span>
                    </span>
                    <button type="button" onClick={() => setViewing(null)} className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-medium border border-(--color-border-default) px-3 hover:bg-(--color-neutral-lightest)">
                      <X className="size-4" /> Exit run
                    </button>
                  </Banner>
                ) : unpublished ? (
                  <Banner>
                    <Info className="size-4" aria-hidden />
                    <span className="flex-1">{flow.state?.published ? "You have unpublished changes" : "This flow isn't published yet"}</span>
                    <button type="button" onClick={publish} disabled={busy === "publish" || incomplete > 0} title={incomplete ? `Complete ${incomplete} step${incomplete > 1 ? "s" : ""} first` : undefined} className="pointer-events-auto h-8 rounded-medium px-3 font-medium text-white disabled:opacity-50" style={{ background: AP.primary }}>
                      {busy === "publish" ? "Publishing…" : "Publish"}
                    </button>
                  </Banner>
                ) : (
                  <Banner>
                    <span className="size-2 rounded-circle" style={{ background: flow.enabled ? "#16A34A" : "var(--color-border-darker)" }} />
                    <span className="flex-1">
                      Published {flow.state?.publishedAt && ago(flow.state.publishedAt)} · {flow.enabled ? "On, runs on its own while the dev server runs" : "Off"}
                    </span>
                    <span className="pointer-events-auto">
                      <Toggle on={flow.enabled} onChange={toggle} label="Flow on" />
                    </span>
                  </Banner>
                )}
                {!viewing && (
                  <div className="flex justify-center">
                    <button type="button" onClick={testFlow} disabled={busy === "test"} className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-medium border bg-white px-3 text-body-md font-medium shadow-sm disabled:opacity-60" style={{ borderColor: AP.primary, color: AP.primary }}>
                      {busy === "test" ? <Loader className="size-4 animate-spin" /> : <Play className="size-4" />}
                      {busy === "test" ? "Testing flow…" : "Test Flow"}
                    </button>
                  </div>
                )}
              </div>
            }
          />
          {picker && <PiecePicker anchor={picker.anchor} trigger={picker.replace ? picker.after === 0 : false} onPick={pick} onClose={() => setPicker(null)} />}
        </div>

        {panel === "step" && stepIndex !== null && (
          <StepPanel
            key={`${stepIndex}-${steps[stepIndex].piece}-${steps[stepIndex].op}-${viewing?.id ?? ""}`}
            steps={steps}
            index={stepIndex}
            conns={conns.data ?? []}
            samples={samples}
            onChange={(s) => edit((l) => l.map((x, j) => (j === stepIndex ? s : x)))}
            onNav={select}
            onClose={() => (setPanel(null), setSel(null))}
            onTest={testStep}
            testing={testingStep}
            tested={tested[steps[stepIndex].name] ?? null}
            result={viewing ? runResult ?? { name: "", title: "", status: "skipped", ms: 0 } : null}
          />
        )}
        {panel === "runs" && <RunsPanel runs={runs.data ?? []} viewing={viewing?.id ?? null} onView={(r) => (setViewing(r), setSel(null))} onReload={runs.reload} onClose={() => setPanel(null)} />}
      </div>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return <div className="flex h-[46px] items-center gap-2.5 rounded-large border border-(--color-border-default) bg-white pr-1.5 pl-4 text-body-md text-(--color-text-primary) shadow-[0_1px_2px_rgb(0_0_0/0.04)]">{children}</div>;
}

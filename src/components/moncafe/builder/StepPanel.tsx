"use client";
// The step settings panel: the step's logo and name (pencil to rename),
// previous / next step and close; then the trigger/action and its fields; "Error handling" for actions; and
// "Test Step" pinned at the bottom with the output underneath. Focusing a field opens the Data Selector beside
// the panel, which inserts earlier steps' data. Fields show that data in words (⟦Week · step 9⟧, or a chip when
// it's all the field holds); "Show data as code" (Advanced) shows the {{step_N['key']}} underneath.
// Viewing a run, the panel shows what the step worked from and what it came back with, in plain English
// (Readable.tsx), with the raw data one click away.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, CircleAlert, Database, LayoutDashboard, Minus, Pencil, Play, Search, Send, ShieldCheck, Split, UserCheck, X } from "lucide-react";
import { AGENT_GROUPS, accessOf, agentGroups } from "@/lib/moncafe/access";
import { cn } from "@/lib/utils";
import { fieldClass } from "@/components/ui/TextField";
import { APPROVER_KEY, APPROVER_MINUTES, ONLY_IF, checkNeedsCompare, defaultsFor, missing, onlyIf, standInOf, withoutOnlyIf, type ConnectionView, type Prop, type Step, type StepRun } from "@/lib/moncafe/pieces";
import { Button } from "@/components/shadcn/button";
import { opFor, piecesFor } from "@/lib/moncafe/customer";
import { usePlace } from "../place";
import { ago } from "../parts";
import { mc, sampleFileUrl, useMc, useTimezone, type AgentFileKind } from "@/lib/moncafe/client";
import { tzName } from "@/lib/moncafe/time";
import { shownText, traceFigures, type Source } from "@/lib/moncafe/figures";
import { AP, PieceLogo, StandInNote, Toggle } from "./ui";
import { Readable, deleteLabelBefore, fromPlain, humanize, plainBlurb, plainRefs, refParts, refSteps, toPlain } from "./Readable";

type Props = {
  flowId: string;
  steps: Step[];
  index: number;
  conns: ConnectionView[];
  samples: Record<string, unknown>;
  onChange: (s: Step) => void;
  onNav: (i: number) => void;
  onClose: () => void;
  onTest: () => Promise<void>;
  testing: boolean;
  tested?: { output?: unknown; error?: string; at: number } | null;
  /** Viewing a run: read-only input and output. */
  result?: StepRun | null;
  /** Viewing a run: every step's entry in it, to trace this step's figures to the steps they came from. */
  runSteps?: StepRun[];
  /** For a step that sends to someone: approved as it is, or needs approval on Publish. */
  /** A sheet was connected here (customers only): read the connections again. */
  onConnected?: () => void;
  approval?: "approved" | "pending";
  /** Viewers: the settings show, but can't be changed or tried. */
  locked?: boolean;
};

export function StepPanel({ flowId, steps, index, conns, onConnected, samples, onChange, onNav, onClose, onTest, testing, tested, result, runSteps, approval, locked }: Props) {
  const step = steps[index];
  const isTrigger = index === 0;
  const place = usePlace();
  const op = opFor(place.customer, step.piece, step.op, isTrigger);
  const [renaming, setRenaming] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const fields = useRef<Record<string, HTMLTextAreaElement | HTMLInputElement | null>>({});
  // A chip's Change: the next pick replaces the field's data instead of going in at the cursor.
  const replacing = useRef<string | null>(null);
  const [advanced, setAdvanced] = useAdvanced();
  const tz = useTimezone();
  const knowledge = useMc(() => mc.knowledge(), "step-panel", "knowledge");
  const managers = (knowledge.data?.managers ?? []).map((m) => m.name).filter(Boolean);
  const choices = useMemo(() => piecesFor(place.customer).flatMap((p) => (isTrigger ? p.triggers : p.actions).map((o) => ({ value: `${p.name}/${o.name}`, label: `${p.title} · ${o.title}`, piece: p.name, op: o }))), [isTrigger, place.customer]);
  const gaps = missing(step, isTrigger);
  const set = (key: string, v: unknown) => onChange({ ...step, input: { ...step.input, [key]: v } });

  // ⌘/Ctrl + G tries the step.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g" && !result && !locked) {
        e.preventDefault();
        void onTest();
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onTest, result, locked]);

  const insert = (token: string) => {
    if (!active) return;
    const el = fields.current[active];
    const cur = String(step.input[active] ?? "");
    if (replacing.current === active) {
      replacing.current = null;
      return set(active, token);
    }
    // In words, the cursor counts the words' characters: the pick goes in there, then the code goes back.
    const { text: shown, map } = advanced ? { text: cur, map: {} } : toPlain(cur, steps);
    const at = el?.selectionStart ?? shown.length;
    const end = el?.selectionEnd ?? at;
    set(active, fromPlain(shown.slice(0, at) + token + shown.slice(end), map));
    const added = advanced ? token.length : toPlain(token, steps).text.length;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + added, at + added);
    });
  };

  return (
    <aside aria-label="Step settings" className="relative flex h-full w-[420px] shrink-0 flex-col border-l border-(--color-border-default) bg-(--color-background-secondary)">
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-(--color-border-default) px-4">
        <PieceLogo piece={step.piece} size={32} />
        {renaming && !result ? (
          <input autoFocus defaultValue={step.displayName} onBlur={(e) => (onChange({ ...step, displayName: e.target.value.trim() || step.displayName }), setRenaming(false))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} aria-label="Step name" className="min-w-0 flex-1 rounded-small border border-(--color-primary) px-1.5 py-0.5 text-[16px] outline-none" />
        ) : (
          <span className="min-w-0 truncate text-[16px] font-medium text-(--color-text-primary)">
            {index + 1}. {step.displayName}
          </span>
        )}
        {!renaming && !result && !locked && (
          <button type="button" aria-label="Edit step name" onClick={() => setRenaming(true)} className="grid size-6 shrink-0 place-items-center rounded-small text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
            <Pencil className="size-3.5" />
          </button>
        )}
                <span className="ml-auto flex shrink-0">
          <button type="button" aria-label="Previous step" disabled={index === 0} onClick={() => onNav(index - 1)} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) disabled:opacity-30">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Next step" disabled={index === steps.length - 1} onClick={() => onNav(index + 1)} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) disabled:opacity-30">
            <ChevronRight className="size-4" />
          </button>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
            <X className="size-4" />
          </button>
        </span>
      </header>

      {result ? (
        <RunResult result={result} steps={steps} props={op?.props} runSteps={runSteps ?? []} index={index} onNav={onNav} />
      ) : (
        <fieldset disabled={locked} className="contents">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            {standInOf(step) && <StandInNote text={standInOf(step)!.note} className="text-body-md" />}
            {(step.input.source === "ask" || step.input.source === "upload") && FILE_KIND[`${step.piece}/${step.op}`] && <AskedFile kind={FILE_KIND[`${step.piece}/${step.op}`]} />}
            {op && <p className="rounded-large bg-(--color-neutral-lightest) px-3 py-2.5 text-body-md leading-6 text-(--color-text-secondary)">{plainBlurb(op.blurb)}</p>}
            <AccessBox step={step} approval={approval} managers={managers} onApprover={(v) => set(APPROVER_KEY, v || undefined)} />

            <Labelled label="What this step is for" hint="One plain sentence, shown on the step's card.">
              <textarea rows={2} className={cn(fieldClass, "h-auto py-2")} value={step.description ?? ""} placeholder="e.g. So the manager checks the week before staff see it." onChange={(e) => onChange({ ...step, description: e.target.value || undefined })} />
            </Labelled>
            {!isTrigger && (
              <Labelled label="Stage" hint="Steps in a row with the same stage fold into one card on the canvas.">
                <input list="mc-stages" className={fieldClass} value={step.group ?? ""} placeholder="e.g. Build the schedule" onChange={(e) => onChange({ ...step, group: e.target.value || undefined })} />
                <datalist id="mc-stages">
                  {[...new Set(steps.map((s) => s.group).filter(Boolean))].map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </Labelled>
            )}

            <Labelled label={isTrigger ? "Starts when" : "What it does"} required>
              <select
                className={fieldClass}
                value={`${step.piece}/${step.op}`}
                onChange={(e) => {
                  const c = choices.find((x) => x.value === e.target.value)!;
                  onChange({ ...step, piece: c.piece, op: c.op.name, displayName: c.op.title, input: defaultsFor(c.op) });
                }}
              >
                {choices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Labelled>

            {isTrigger && !locked && step.piece === "http" && step.op === "webhook" && <HookAddress flowId={flowId} />}
            {isTrigger && step.piece === "schedule" && step.op !== "every_x_minutes" && (
              <p className="text-body-sm text-(--color-text-secondary)">
                Times are {tzName(tz)}.{" "}
                <Link href={place.timezone} className="text-(--color-text-clickable) underline-offset-2 hover:underline">
                  Change the time zone
                </Link>
              </p>
            )}
            {op?.props.map((p) =>
              step.piece === "ai" && step.op === "agent" && p.key === "tools" ? (
                <AgentData key={p.key} value={step.input.tools} onChange={(v) => set("tools", v)} />
              ) : (
              <Field key={p.key} prop={p} piece={step.piece} value={step.input[p.key]} conns={conns} onConnected={onConnected} invalid={gaps.includes(p.label)} onChange={(v) => set(p.key, v)} onFocus={() => ((replacing.current = null), setActive(p.key))} onPick={() => ((replacing.current = p.key), setActive(p.key))} plain={!advanced} bind={(el) => (fields.current[p.key] = el)} replyRef={steps[0].piece === "telegram-bot" && !isTrigger ? "{{trigger['message']['chat']['id']}}" : null} steps={steps} />
              ),
            )}

            {op?.props.some((p) => ["text", "long_text", "chat"].includes(p.type)) && (
              <Switchy label="Show data as code" note="Advanced: data from earlier steps shows as {{step_N['key']}}, the way the engine reads it." on={advanced} onChange={setAdvanced} />
            )}

            {!isTrigger && (
              <section className="space-y-3 border-t border-(--color-border-default) pt-4">
                <h3 className="flex items-center gap-1.5 text-body-md font-medium text-(--color-text-secondary)">
                  <Split className="size-4" aria-hidden /> Only run this step if…
                </h3>
                <Switchy
                  label="Check something first"
                  note="Skips this step, and every step that uses it, unless the check passes. Two steps with opposite checks make an if / else (e.g. the manager's answer is Approve, or isn't)."
                  on={!!onlyIf(step.input)}
                  onChange={(v) => onChange({ ...step, input: v ? { ...step.input, _if_value: "", _if_check: "is", _if_compare: "" } : withoutOnlyIf(step.input) })}
                />
                {onlyIf(step.input) &&
                  ONLY_IF.filter((p) => p.key !== "_if_compare" || checkNeedsCompare(String(step.input._if_check))).map((p) => (
                    <Field key={p.key} prop={p} piece={step.piece} value={step.input[p.key]} conns={conns} onConnected={onConnected} invalid={p.key === "_if_value" && !String(step.input._if_value ?? "").trim()} onChange={(v) => set(p.key, v)} onFocus={() => ((replacing.current = null), setActive(p.key))} onPick={() => ((replacing.current = p.key), setActive(p.key))} plain={!advanced} bind={(el) => (fields.current[p.key] = el)} replyRef={null} steps={steps} />
                  ))}
              </section>
            )}

            {!isTrigger && (
              <section className="space-y-3 border-t border-(--color-border-default) pt-4">
                <h3 className="flex items-center gap-1.5 text-body-md font-medium text-(--color-text-secondary)">
                  <ShieldCheck className="size-4" aria-hidden /> If this step fails
                </h3>
                <Switchy label="Keep going" note="The rest of the steps still run, and they can see what went wrong." on={!!step.continueOnFailure} onChange={(v) => onChange({ ...step, continueOnFailure: v })} />
                <Switchy label="Try again first" note="Tries up to 4 more times before giving up." on={!!step.retry} onChange={(v) => onChange({ ...step, retry: v })} />
              </section>
            )}

            {tested && (
              <section className="space-y-2 border-t border-(--color-border-default) pt-4">
                <h3 className="flex items-center justify-between text-body-md font-medium text-(--color-text-primary)">
                  {tested.error ? <span className="text-(--color-text-danger)">Test failed</span> : "What it came back with"}
                  <span className="text-body-sm font-normal text-(--color-text-secondary)">Tried {ago(tested.at)}</span>
                </h3>
                {tested.error ? <p className="rounded-medium bg-(--color-danger-lightest) p-3 text-body-sm text-(--color-text-danger)">{tested.error}</p> : <Readable value={tested.output} steps={steps} />}
              </section>
            )}
          </div>

          <footer className="shrink-0 border-t border-(--color-border-default) p-3">
            <button type="button" onClick={() => void onTest()} disabled={testing} className="flex h-9 w-full items-center justify-center gap-2 rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) text-body-md font-medium text-(--color-text-primary) shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-colors hover:bg-(--color-neutral-lightest) disabled:opacity-60">
              <Play className={cn("size-4", testing && "animate-pulse")} aria-hidden />
              {testing ? "Trying…" : "Try this step"}
              <span className="text-body-sm text-(--color-text-tertiary)">⌘ G</span>
            </button>
          </footer>

          {active && <DataSelector steps={steps.slice(0, index)} samples={samples} onInsert={insert} onClose={() => setActive(null)} onGoTo={onNav} />}
        </fieldset>
      )}
    </aside>
  );
}

/** An AI Agent step's data, switched on or off by group (lib/moncafe/access AGENT_GROUPS). */
function AgentData({ value, onChange }: { value: unknown; onChange: (v: string) => void }) {
  const on = agentGroups(value);
  const set = (id: string, v: boolean) => {
    const next = AGENT_GROUPS.map((g) => g.id).filter((g) => (g === id ? v : on.includes(g)));
    if (next.length) onChange(next.join(","));
  };
  return (
    <Labelled label="What it can look at" hint="Switch off what this agent doesn't need. At least one stays on.">
      <ul className="divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
        {AGENT_GROUPS.map((g) => (
          <li key={g.id} className="flex items-center gap-2 px-3 py-2 text-body-md text-(--color-text-primary)">
            <span className="min-w-0 flex-1">{g.label}</span>
            <Toggle on={on.includes(g.id)} disabled={on.length === 1 && on.includes(g.id)} onChange={(v) => set(g.id, v)} label={g.label} />
          </li>
        ))}
      </ul>
    </Labelled>
  );
}

/** What the step can see and who it reaches (lib/moncafe/access). Sending steps need the owner's approval at
 *  Publish, and can also ask someone each time before they send (APPROVER_KEY). */
function AccessBox({ step, approval, managers, onApprover }: { step: Step; approval?: "approved" | "pending"; managers: string[]; onApprover: (v: string) => void }) {
  const a = accessOf(step);
  if (!a.reads.length && !a.sends && !a.updates) return null;
  return (
    <section aria-label="Data access" className="space-y-1.5 rounded-large border border-(--color-border-default) px-3 py-2.5 text-body-sm text-(--color-text-secondary)">
      {a.reads.length > 0 && (
        <p className="flex items-start gap-1.5">
          <Database className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-medium text-(--color-text-primary)">Can read: </span>
            {a.reads.join(", ")}
          </span>
        </p>
      )}
      {a.updates && (
        <p className="flex items-start gap-1.5">
          <LayoutDashboard className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-medium text-(--color-text-primary)">Updates: </span>
            {a.updates}
          </span>
        </p>
      )}
      {a.sends && (
        <p className="flex items-start gap-1.5">
          <Send className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-(--color-text-primary)">Sends to: </span>
            {a.sends}
            <span className={cn("mt-1 flex items-center gap-1", approval === "approved" ? "text-(--color-text-success)" : "text-(--color-text-warning)")}>
              {approval === "approved" ? <ShieldCheck className="size-3.5" aria-hidden /> : <CircleAlert className="size-3.5" aria-hidden />}
              {approval === "approved" ? "Approved by you" : "You approve this when you publish. Changing the step asks again"}
            </span>
          </span>
        </p>
      )}
      {a.sends && !(step.piece === "approval" && step.op === "ask") && (
        <label className="flex items-center gap-2 pt-1">
          <UserCheck className="size-3.5 shrink-0" aria-hidden />
          <span className="shrink-0 font-medium text-(--color-text-primary)">Each time, ask first:</span>
          <select className={cn(fieldClass, "h-8 min-w-0 flex-1 py-0 text-body-sm")} value={String(step.input[APPROVER_KEY] ?? "")} onChange={(e) => onApprover(e.target.value)}>
            <option value="">Nobody</option>
            <option value="owner">You (Telegram)</option>
            {managers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      )}
      {a.sends && String(step.input[APPROVER_KEY] ?? "") && <p className="pl-5">They get Send / Skip on Telegram before it goes out. No answer in {APPROVER_MINUTES / 60} hours: it isn&apos;t sent.</p>}
    </section>
  );
}

/** A customer picks a sheet here, or connects one: they have no Integrations page. */
function SheetPick({ prop, sheets, value, invalid, onChange, onConnected }: { prop: Prop; sheets: ConnectionView[]; value: string; invalid: boolean; onChange: (v: unknown) => void; onConnected?: () => void }) {
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = adding || !sheets.length;
  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const c = await mc.connectGoogleSheet(link, name);
      onConnected?.();
      onChange(c.id);
      setAdding(false);
      setLink("");
      setName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      {sheets.length > 0 && (
        <Labelled label={prop.label} required={prop.required} invalid={invalid}>
          <select className={cn(fieldClass, invalid && "border-(--color-danger-default)")} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose a sheet…</option>
            {sheets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Labelled>
      )}
      {open ? (
        <div className="space-y-3 rounded-large border border-(--color-border-default) p-3">
          <p className="text-body-sm text-(--color-text-secondary)">In Google Sheets, press Share and choose “Anyone with the link” as Viewer. Anyone who has that link can then read the sheet, so leave private details out of it.</p>
          <Labelled label="Sheet link">
            <input className={fieldClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" autoComplete="off" spellCheck={false} />
          </Labelled>
          <Labelled label="Name">
            <input className={fieldClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Supplier prices" autoComplete="off" />
          </Labelled>
          {error && <p role="alert" className="text-body-sm text-(--color-text-danger)">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !link.trim()} onClick={() => void connect()}>{busy ? "Connecting…" : "Connect sheet"}</Button>
            {sheets.length > 0 && <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>}
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="text-body-sm text-(--color-text-clickable) hover:underline">Connect another sheet</button>
      )}
    </div>
  );
}

function Labelled({ label, required, invalid, hint, children }: { label: string; required?: boolean; invalid?: boolean; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className={cn("text-body-md font-medium", invalid ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>
        {label}
        {required && <span className="text-(--color-text-danger)"> *</span>}
      </span>
      {children}
      {hint && <span className="text-body-sm text-(--color-text-secondary)">{typeof hint === "string" ? plainRefs(hint, []) : hint}</span>}
    </label>
  );
}

function Switchy({ label, note, on, onChange }: { label: string; note: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <Toggle on={on} onChange={onChange} label={label} />
        <span className="text-body-md text-(--color-text-primary)">{label}</span>
      </div>
      <p className="mt-1 text-body-sm text-(--color-text-secondary)">{note}</p>
    </div>
  );
}

function Field({ prop, piece, value, conns, onConnected, invalid, onChange, onFocus, onPick, plain, bind, replyRef, steps }: { prop: Prop; piece: string; value: unknown; conns: ConnectionView[]; onConnected?: () => void; invalid: boolean; onChange: (v: unknown) => void; onFocus: () => void; onPick: () => void; plain: boolean; bind: (el: HTMLTextAreaElement | HTMLInputElement | null) => void; replyRef: string | null; steps: Step[] }) {
  const place = usePlace();
  const v = value == null ? "" : String(value);
  const cls = cn(fieldClass, invalid && "border-(--color-danger-default)");
  if (prop.type === "connection") {
    const bots = conns.filter((c) => c.piece === piece);
    const sheets = piece === "google-sheets";
    if (sheets && place.customer)
      return (
        <SheetPick prop={prop} sheets={bots} value={v} invalid={invalid} onChange={onChange} onConnected={onConnected} />
      );
    return (
      <Labelled
        label={prop.label}
        required={prop.required}
        invalid={invalid}
        hint={
          !bots.length ? (
            <Link href={sheets ? "/integrations?app=google-sheets" : place.telegram} className="text-(--color-text-danger) underline">
              {sheets ? "No sheet connected. Connect Google Sheets" : "No bot connected. Connect Telegram"}
            </Link>
          ) : sheets && v && !bots.some((b) => b.id === v) ? (
            <span className="text-(--color-text-danger)">This sheet was disconnected. Pick another.</span>
          ) : sheets ? (
            prop.hint
          ) : undefined
        }
      >
        <select className={cls} value={v} onChange={(e) => onChange(e.target.value)} disabled={!bots.length}>
          {!bots.length ? <option value="">No connection</option> : sheets ? <option value="">Choose a sheet…</option> : <option value="">{bots[0].name} (default)</option>}
          {bots.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </Labelled>
    );
  }
  if (prop.type === "select")
    return (
      <Labelled label={prop.label} required={prop.required} hint={prop.hint}>
        <select className={cls} value={v} onChange={(e) => onChange(e.target.value)}>
          {prop.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Labelled>
    );
  if (prop.type === "number")
    return (
      <Labelled label={prop.label} required={prop.required} invalid={invalid} hint={prop.hint}>
        <input ref={bind} className={cls} type="number" value={v} onFocus={onFocus} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
      </Labelled>
    );
  const def = conns.find((c) => c.piece === "telegram-bot")?.meta;
  const only = plain && /^\s*\{\{[^{}]*\}\}\s*$/.test(v) ? refParts(v.trim(), steps) : null;
  const { text: shown, map } = plain ? toPlain(v, steps) : { text: v, map: {} };
  const from = plain && !only ? refSteps(v, steps) : [];
  const edit = (text: string) => onChange(plain ? fromPlain(text, map) : text);
  // Backspace right after ⟦a label⟧ takes the whole label out, like a chip.
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    const el = e.currentTarget;
    if (!plain || e.key !== "Backspace" || el.selectionStart !== el.selectionEnd) return;
    const cut = deleteLabelBefore(el.value, el.selectionStart ?? 0);
    if (!cut) return;
    e.preventDefault();
    edit(cut.text);
    requestAnimationFrame(() => el.setSelectionRange(cut.at, cut.at));
  };
  const plainFont = plain ? "" : "font-mono text-[12.5px]";
  return (
    <Labelled label={prop.label} required={prop.required} invalid={invalid} hint={prop.hint}>
      {only ? (
        <span className={cn(cls, "flex h-auto min-h-10 items-center gap-2 py-1.5")}>
          <Database className="size-4 shrink-0 text-(--color-text-secondary)" aria-hidden />
          <span className="min-w-0 flex-1 text-body-md text-(--color-text-primary)">
            <span className="font-medium">{only.field}</span>
            <span className="text-(--color-text-secondary)"> from {only.step ? `${only.step}. ` : ""}{only.stepName}</span>
          </span>
          <button type="button" onClick={(e) => (e.preventDefault(), onPick())} className="shrink-0 rounded-small px-1.5 text-body-sm hover:bg-(--color-brand-lightest)" style={{ color: AP.primary }}>
            Change
          </button>
          <button type="button" aria-label={`Clear ${prop.label}`} onClick={(e) => (e.preventDefault(), onChange(""))} className="grid size-6 shrink-0 place-items-center rounded-small text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
            <X className="size-3.5" />
          </button>
        </span>
      ) : prop.type === "long_text" ? (
        <textarea ref={bind} className={cn(cls, "h-auto min-h-28 resize-y py-2 leading-5", plainFont)} rows={6} value={shown} onFocus={onFocus} onKeyDown={onKeyDown} onChange={(e) => edit(e.target.value)} />
      ) : (
        <input ref={bind} className={cn(cls, prop.type === "chat" && plainFont)} value={shown} onFocus={onFocus} onKeyDown={onKeyDown} onChange={(e) => edit(e.target.value)} placeholder={prop.type === "chat" && def?.defaultChatTitle ? `Default chat: ${def.defaultChatTitle}` : undefined} />
      )}
      {from.length > 0 && <span className="text-body-sm text-(--color-text-secondary)">⟦ ⟧ is data from an earlier step: {from.join("; ")}.</span>}
      {!plain && v.includes("{{") && v.replace(/\{\{[^}]*\}\}/g, "").trim().length < 2 && <span className="text-body-sm text-(--color-text-primary)">Uses {plainRefs(v, steps)}</span>}
      {prop.type === "chat" && replyRef && v !== replyRef && (
        <button type="button" onClick={() => onChange(replyRef)} className="self-start rounded-circle border border-(--color-border-default) px-2 py-0.5 text-body-sm hover:border-(--color-primary)">
          Reply in the trigger&apos;s chat
        </button>
      )}
    </Labelled>
  );
}

const ADVANCED_KEY = "mc-builder-code";

/** "Show data as code", kept for next time on this browser. */
function useAdvanced(): [boolean, (v: boolean) => void] {
  const on = useSyncExternalStore(
    (changed) => (window.addEventListener(ADVANCED_KEY, changed), () => window.removeEventListener(ADVANCED_KEY, changed)),
    () => localStorage.getItem(ADVANCED_KEY) === "1",
    () => false,
  );
  return [on, (v) => (localStorage.setItem(ADVANCED_KEY, v ? "1" : "0"), window.dispatchEvent(new Event(ADVANCED_KEY)))];
}

// ───────── Data Selector ─────────

const token = (path: (string | number)[]) => `{{${path[0]}${path.slice(1).map((k) => (typeof k === "number" ? `[${k}]` : `['${k}']`)).join("")}}}`;

function DataSelector({ steps, samples, onInsert, onClose, onGoTo }: { steps: Step[]; samples: Record<string, unknown>; onInsert: (t: string) => void; onClose: () => void; onGoTo: (i: number) => void }) {
  const [q, setQ] = useState("");
  const [min, setMin] = useState(false);
  return (
    <div className={cn("absolute right-[calc(100%+12px)] bottom-3 z-30 flex w-[440px] flex-col overflow-hidden rounded-large border border-(--color-border-default) bg-white shadow-[0_16px_48px_rgb(0_0_0/0.16)]", min ? "h-[52px]" : "h-[480px]")} onMouseDown={(e) => e.preventDefault()}>
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-(--color-border-default) px-4">
        <Database className="size-4 text-(--color-text-secondary)" aria-hidden />
        <span className="flex-1 text-[16px] font-medium text-(--color-text-primary)">Use data from earlier steps</span>
        <button type="button" aria-label={min ? "Expand" : "Minimise"} onClick={() => setMin((m) => !m)} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
          <Minus className="size-4" />
        </button>
        <button type="button" aria-label="Close data selector" onClick={onClose} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
          <X className="size-4" />
        </button>
      </header>
      {!min && (
        <>
          <div className="p-3">
            <label className="flex h-9 items-center gap-2 rounded-medium border border-(--color-border-default) px-3">
              <Search className="size-4 text-(--color-text-secondary)" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search data" className="min-w-0 flex-1 bg-transparent text-body-md outline-none" onMouseDown={(e) => e.stopPropagation()} />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            {steps.length ? (
              steps.map((s, i) => {
                const ref = i === 0 ? "trigger" : `step_${i}`;
                const sample = samples[ref];
                return (
                  <details key={s.name} open={i === steps.length - 1} className="mb-1.5 rounded-medium border border-(--color-border-default)">
                    <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-body-md text-(--color-text-primary)">
                      <PieceLogo piece={s.piece} size={22} />
                      <span className="flex-1 truncate">
                        {i + 1}. {s.displayName}
                      </span>
                      <button type="button" onClick={(e) => (e.preventDefault(), onInsert(token([ref])))} className="rounded-small px-1.5 text-body-sm hover:bg-(--color-brand-lightest)" style={{ color: AP.primary }}>
                        Use all
                      </button>
                    </summary>
                    <div className="border-t border-(--color-border-default) px-2 py-1.5">
                      {sample === undefined ? (
                        <p className="flex items-center justify-between gap-2 px-1 py-1.5 text-body-sm text-(--color-text-secondary)">
                          Nothing to pick yet. Try that step first.
                          <button type="button" onClick={() => onGoTo(i)} className="shrink-0" style={{ color: AP.primary }}>
                            Open step
                          </button>
                        </p>
                      ) : (
                        <Tree value={sample} path={[ref]} q={q.trim().toLowerCase()} onInsert={onInsert} />
                      )}
                    </div>
                  </details>
                );
              })
            ) : (
              <p className="px-1 py-6 text-center text-body-md text-(--color-text-secondary)">This is the first step, so there&apos;s nothing earlier to use.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Tree({ value, path, q, onInsert }: { value: unknown; path: (string | number)[]; q: string; onInsert: (t: string) => void }) {
  if (value === null || typeof value !== "object") return null;
  const entries = Array.isArray(value) ? value.slice(0, 10).map((v, i) => [i, v] as const) : Object.entries(value as Record<string, unknown>);
  return (
    <ul className={cn(path.length > 1 && "ml-3 border-l border-(--color-border-default) pl-2")}>
      {entries.map(([k, v]) => {
        const p = [...path, k];
        const leaf = v === null || typeof v !== "object";
        if (q && leaf && !`${k} ${String(v)}`.toLowerCase().includes(q)) return null;
        return (
          <li key={String(k)}>
            <button type="button" onClick={() => onInsert(token(p))} className="group flex w-full items-center gap-2 rounded-small px-1.5 py-1 text-left text-body-sm hover:bg-(--color-brand-lightest)">
              <span className="shrink-0 font-medium text-(--color-text-primary)">{String(k)}</span>
              <span className="min-w-0 flex-1 truncate text-(--color-text-secondary)">{leaf ? String(v) : Array.isArray(v) ? `${v.length} items` : ""}</span>
              <span className="hidden shrink-0 group-hover:inline" style={{ color: AP.primary }}>
                Use
              </span>
            </button>
            {!leaf && <Tree value={v} path={p} q={q} onInsert={onInsert} />}
          </li>
        );
      })}
    </ul>
  );
}

function RunResult({ result, steps, props, runSteps, index, onNav }: { result: StepRun; steps: Step[]; props?: Prop[]; runSteps: StepRun[]; index: number; onNav: (i: number) => void }) {
  const ok = result.status === "succeeded";
  const failed = result.status === "failed";
  const took = result.ms < 1000 ? `${result.ms} ms` : `${(result.ms / 1000).toFixed(1)} s`;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex items-center gap-2.5 border-b border-(--color-border-default) px-4 py-3">
        <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-circle", ok ? "bg-(--color-success-lightest) text-(--color-text-success)" : failed ? "bg-(--color-danger-lightest) text-(--color-text-danger)" : "bg-(--color-neutral-lightest) text-(--color-text-secondary)")}>
          {ok ? <Check className="size-3.5" /> : failed ? <CircleAlert className="size-3.5" /> : <Minus className="size-3.5" />}
        </span>
        <span className="flex-1 text-body-md font-medium text-(--color-text-primary)">{ok ? "Ran fine" : failed ? "Didn't work" : "Skipped this run"}</span>
        {result.status !== "skipped" && (
          <span className="text-body-sm text-(--color-text-secondary)">
            Took {took}
            {result.attempts && result.attempts > 1 ? ` · ${result.attempts} tries` : ""}
          </span>
        )}
      </div>
      <div className="space-y-6 p-4">
        {result.error && <p className="rounded-medium bg-(--color-danger-lightest) p-3 text-body-md leading-6 text-(--color-text-danger)">{result.error}</p>}
        {result.input !== undefined && (
          <section>
            <h3 className="mb-1 text-body-sm font-medium tracking-wide text-(--color-text-tertiary) uppercase">What it worked from</h3>
            <Readable value={result.input} steps={steps} props={props} />
          </section>
        )}
        {result.output !== undefined && (
          <section>
            <h3 className="mb-1 text-body-sm font-medium tracking-wide text-(--color-text-tertiary) uppercase">What it came back with</h3>
            <Readable value={result.output} steps={steps} />
          </section>
        )}
        {result.status === "skipped" && <p className="text-body-md text-(--color-text-secondary)">{result.note ?? "An earlier step stopped the run, so this one didn't go."}</p>}
        {result.status !== "skipped" && <FigureTrace result={result} steps={steps} runSteps={runSteps} index={index} onNav={onNav} />}
      </div>
    </div>
  );
}

// ───────── Source: Ask me for a file ─────────

const FILE_KIND: Record<string, AgentFileKind> = { "scheduling/get_shifts": "shifts", "scheduling/get_staff": "staff", "korefi/get_order_list": "order-list" };

/** How the step gets its file, and the one it has now. */
function AskedFile({ kind }: { kind: AgentFileKind }) {
  const info = useMc(() => mc.fileInfo(kind), kind);
  const f = info.data;
  return (
    <div className="space-y-1.5 rounded-large border border-(--color-border-default) px-3 py-2.5 text-body-md leading-6 text-(--color-text-secondary)">
      <p>When a run needs {kind === "shifts" ? "today's shifts" : "the order list"} and has none that fits, it pauses and asks you in the KoreFi chat and on Telegram. Send a CSV or Excel file, or paste a Google Sheet link.</p>
      <p className="text-(--color-text-primary)">{f ? `Now using ${f.sheet ? "a Google Sheet" : f.name}: ${f.rows} rows, sent in ${f.from === "telegram" ? "Telegram" : "the KoreFi chat"} ${ago(new Date(f.at).toISOString())}.` : info.loading ? "Checking for a file…" : "No file yet."}</p>
      <a href={sampleFileUrl(kind)} className="text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline">
        Download a sample to try it
      </a>
    </div>
  );
}

// ───────── When a web request arrives ─────────

/** The agent's private web address, to paste into the other system. It works once the agent is published and on. */
function HookAddress({ flowId }: { flowId: string }) {
  const hook = useMc(() => mc.hookPath(flowId), flowId, `hook:${flowId}`);
  const [copied, setCopied] = useState(false);
  const url = hook.data && typeof window !== "undefined" ? `${window.location.origin}${hook.data.path}` : "";
  return (
    <div className="space-y-1.5 rounded-large border border-(--color-border-default) px-3 py-2.5">
      <p className="text-body-md font-medium text-(--color-text-primary)">This agent&apos;s web address</p>
      {hook.error ? (
        <p className="text-body-sm text-(--color-text-danger)">{hook.error.message}</p>
      ) : (
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-small bg-(--color-neutral-lightest) px-2 py-1 text-[12px]">{url || "Loading…"}</code>
          <button type="button" disabled={!url} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))} className="shrink-0 rounded-small px-1.5 text-body-sm hover:bg-(--color-brand-lightest)" style={{ color: AP.primary }}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      <p className="text-body-sm text-(--color-text-secondary)">Paste it into your POS or Zapier. A POST (JSON is best) or GET starts the agent once it&apos;s published and on; later steps can use what was sent. Keep it private: anyone with it can start the agent.</p>
    </div>
  );
}

// ───────── Where the numbers came from ─────────

/**
 * Each figure this step showed or sent, matched to the earlier step and field it came from in this run, so the owner
 * can see every number is KoreFi's, not made up. One that no earlier step has is flagged. The AI Agent step's own
 * answer is checked against what it looked up instead (its output's `numbers`).
 */
function FigureTrace({ result, steps, runSteps, index, onNav }: { result: StepRun; steps: Step[]; runSteps: StepRun[]; index: number; onNav: (i: number) => void }) {
  const step = steps[index];
  const agent = step?.piece === "ai" && step.op === "agent";
  const sources: Source[] = steps.slice(0, index).flatMap((s, i) => {
    const r = runSteps.find((x) => x.name === (i === 0 ? "trigger" : `step_${i}`));
    return r && r.status === "succeeded" && r.output !== undefined ? [{ step: r.name, title: s.displayName, number: i + 1, output: r.output }] : [];
  });
  const traced = traceFigures(shownText(result.input, agent ? undefined : result.output), sources).slice(0, 24);
  const own = agent ? (result.output as { numbers?: { checked: number; unverified: string[] } } | undefined)?.numbers : undefined;
  if (!traced.length && !own?.checked) return null;
  const loose = traced.filter((t) => !t.from).length;
  return (
    <section>
      <h3 className="mb-1 text-body-sm font-medium tracking-wide text-(--color-text-tertiary) uppercase">Where the numbers came from</h3>
      {own && (
        <p className={cn("mb-2 text-body-sm", own.unverified.length ? "text-(--color-text-warning)" : "text-(--color-text-secondary)")}>
          {own.unverified.length ? `In its answer, not found in what it looked up: ${own.unverified.join(", ")}.` : own.checked ? `All ${own.checked} figures in its answer match what it looked up.` : ""}
        </p>
      )}
      {traced.length > 0 && (
        <ul className="divide-y divide-(--color-border-default) rounded-medium border border-(--color-border-default)">
          {traced.map((t) => (
            <li key={t.text} className="flex items-baseline gap-3 px-3 py-1.5 text-body-sm">
              <span className="w-24 shrink-0 font-medium tabular-nums text-(--color-text-primary)">{t.text}</span>
              {t.from ? (
                <button type="button" onClick={() => onNav(t.from!.number - 1)} className="min-w-0 flex-1 truncate text-left text-(--color-text-secondary) hover:text-(--color-text-clickable)" title="Open that step">
                  {t.from.number}. {t.from.title}
                  {t.from.path.length ? ` › ${t.from.path.filter((k) => typeof k === "string").slice(-2).map((k) => humanize(k)).join(" › ")}` : ""}
                </button>
              ) : (
                <span className="min-w-0 flex-1 text-(--color-text-warning)">Not from an earlier step</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {loose > 0 && <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">A figure not from an earlier step was written or worked out here (by the AI, or typed into the step).</p>}
    </section>
  );
}

"use client";
// The step settings panel, after Activepieces': the step's logo and name (pencil to rename), piece version,
// previous / next step and close; then the trigger/action and its fields; "Error handling" for actions; and
// "Test Step" pinned at the bottom with the output underneath. Focusing a field opens the Data Selector beside
// the panel, which inserts earlier steps' data as {{step_N['key']}}.
// Viewing a run, the panel shows that step's input and output instead.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleAlert, Database, Minus, Pencil, Play, Search, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fieldClass } from "@/components/ui/TextField";
import { PIECES, defaultsFor, missing, opOf, pieceOf, type ConnectionView, type Prop, type Step, type StepRun } from "@/lib/moncafe/pieces";
import { ago } from "../parts";
import { AP, JsonView, PieceLogo, Toggle } from "./ui";

type Props = {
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
};

export function StepPanel({ steps, index, conns, samples, onChange, onNav, onClose, onTest, testing, tested, result }: Props) {
  const step = steps[index];
  const isTrigger = index === 0;
  const op = opOf(step.piece, step.op, isTrigger);
  const piece = pieceOf(step.piece);
  const [renaming, setRenaming] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const fields = useRef<Record<string, HTMLTextAreaElement | HTMLInputElement | null>>({});
  const choices = useMemo(() => PIECES.flatMap((p) => (isTrigger ? p.triggers : p.actions).map((o) => ({ value: `${p.name}/${o.name}`, label: `${p.title} · ${o.title}`, piece: p.name, op: o }))), [isTrigger]);
  const gaps = missing(step, isTrigger);
  const set = (key: string, v: unknown) => onChange({ ...step, input: { ...step.input, [key]: v } });

  // ⌘/Ctrl + G tests the step, as in Activepieces.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g" && !result) {
        e.preventDefault();
        void onTest();
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onTest, result]);

  const insert = (token: string) => {
    if (!active) return;
    const el = fields.current[active];
    const cur = String(step.input[active] ?? "");
    const at = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? at;
    set(active, cur.slice(0, at) + token + cur.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };

  return (
    <aside aria-label="Step settings" className="relative flex h-full w-[420px] shrink-0 flex-col border-l border-(--color-border-default) bg-white">
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-(--color-border-default) px-4">
        <PieceLogo piece={step.piece} size={32} />
        {renaming && !result ? (
          <input autoFocus defaultValue={step.displayName} onBlur={(e) => (onChange({ ...step, displayName: e.target.value.trim() || step.displayName }), setRenaming(false))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} aria-label="Step name" className="min-w-0 flex-1 rounded-small border border-[#6E41E2] px-1.5 py-0.5 text-[16px] outline-none" />
        ) : (
          <span className="min-w-0 truncate text-[16px] font-medium text-(--color-text-primary)">
            {index + 1}. {step.displayName}
          </span>
        )}
        {!renaming && !result && (
          <button type="button" aria-label="Edit step name" onClick={() => setRenaming(true)} className="grid size-6 shrink-0 place-items-center rounded-small text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
            <Pencil className="size-3.5" />
          </button>
        )}
        <span className="shrink-0 text-body-sm text-(--color-text-tertiary)">{piece?.version}</span>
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
        <RunResult result={result} />
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            {op && <p className="rounded-large border border-(--color-border-default) p-3 text-body-md text-(--color-text-secondary)">{op.blurb}</p>}

            <Labelled label={isTrigger ? "Trigger" : "Action"} required>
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

            {op?.props.map((p) => (
              <Field key={p.key} prop={p} value={step.input[p.key]} conns={conns} invalid={gaps.includes(p.label)} onChange={(v) => set(p.key, v)} onFocus={() => setActive(p.key)} bind={(el) => (fields.current[p.key] = el)} replyRef={steps[0].piece === "telegram-bot" && !isTrigger ? "{{trigger['message']['chat']['id']}}" : null} />
            ))}

            {!isTrigger && (
              <section className="space-y-3 border-t border-(--color-border-default) pt-4">
                <h3 className="flex items-center gap-1.5 text-body-md font-medium text-(--color-text-secondary)">
                  <ShieldCheck className="size-4" aria-hidden /> Error handling
                </h3>
                <Switchy label="Continue on Failure" note="Keeps the flow going when this step fails. Later steps see { error } as its output." on={!!step.continueOnFailure} onChange={(v) => onChange({ ...step, continueOnFailure: v })} />
                <Switchy label="Retry on Failure" note="Retries up to 4 times before failing the step." on={!!step.retry} onChange={(v) => onChange({ ...step, retry: v })} />
              </section>
            )}

            {tested && (
              <section className="space-y-2 border-t border-(--color-border-default) pt-4">
                <h3 className="flex items-center justify-between text-body-md font-medium text-(--color-text-primary)">
                  {tested.error ? <span className="text-(--color-text-danger)">Test failed</span> : "Output"}
                  <span className="text-body-sm font-normal text-(--color-text-secondary)">Tested {ago(tested.at)}</span>
                </h3>
                {tested.error ? <p className="rounded-medium bg-(--color-danger-lightest) p-3 text-body-sm text-(--color-text-danger)">{tested.error}</p> : <div className="max-h-80 overflow-auto rounded-medium border border-(--color-border-default) bg-(--color-neutral-lightest) p-3 font-mono text-[12px] leading-5"><JsonView value={tested.output} /></div>}
              </section>
            )}
          </div>

          <footer className="shrink-0 border-t border-(--color-border-default) p-3">
            <button type="button" onClick={() => void onTest()} disabled={testing} className="flex h-9 w-full items-center justify-center gap-2 rounded-medium text-body-md font-medium transition-colors disabled:opacity-60" style={{ background: AP.primarySoft, color: AP.primary }}>
              <Play className={cn("size-4", testing && "animate-pulse")} aria-hidden />
              {testing ? "Testing…" : isTrigger ? "Test Trigger" : "Test Step"}
              <span className="text-body-sm opacity-70">⌘ + G</span>
            </button>
          </footer>

          {active && <DataSelector steps={steps.slice(0, index)} samples={samples} onInsert={insert} onClose={() => setActive(null)} onGoTo={onNav} />}
        </>
      )}
    </aside>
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
      {hint && <span className="text-body-sm text-(--color-text-secondary)">{hint}</span>}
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

function Field({ prop, value, conns, invalid, onChange, onFocus, bind, replyRef }: { prop: Prop; value: unknown; conns: ConnectionView[]; invalid: boolean; onChange: (v: unknown) => void; onFocus: () => void; bind: (el: HTMLTextAreaElement | HTMLInputElement | null) => void; replyRef: string | null }) {
  const v = value == null ? "" : String(value);
  const cls = cn(fieldClass, invalid && "border-(--color-danger-default)");
  if (prop.type === "connection") {
    const bots = conns.filter((c) => c.piece === "telegram-bot");
    return (
      <Labelled label={prop.label} required={prop.required} hint={!bots.length ? <Link href="/integrations?app=telegram" className="text-(--color-text-danger) underline">No bot connected. Connect Telegram</Link> : undefined}>
        <select className={cls} value={v} onChange={(e) => onChange(e.target.value)} disabled={!bots.length}>
          {bots.length ? <option value="">{bots[0].name} (default)</option> : <option value="">No connection</option>}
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
  return (
    <Labelled label={prop.label} required={prop.required} invalid={invalid} hint={prop.hint}>
      {prop.type === "long_text" ? (
        <textarea ref={bind} className={cn(cls, "h-auto min-h-28 resize-y py-2 font-mono text-[12.5px] leading-5")} rows={6} value={v} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input ref={bind} className={cn(cls, prop.type === "chat" && "font-mono text-[12.5px]")} value={v} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} placeholder={prop.type === "chat" && def?.defaultChatTitle ? `Default chat: ${def.defaultChatTitle}` : undefined} />
      )}
      {prop.type === "chat" && replyRef && (
        <button type="button" onClick={() => onChange(replyRef)} className="self-start rounded-circle border border-(--color-border-default) px-2 py-0.5 text-body-sm hover:border-[#6E41E2]">
          Reply in the trigger&apos;s chat
        </button>
      )}
    </Labelled>
  );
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
        <span className="flex-1 text-[16px] font-medium text-(--color-text-primary)">Data Selector</span>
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
                      <button type="button" onClick={(e) => (e.preventDefault(), onInsert(token([ref])))} className="rounded-small px-1.5 text-body-sm hover:bg-[rgba(110,65,226,0.08)]" style={{ color: AP.primary }}>
                        Insert all
                      </button>
                    </summary>
                    <div className="border-t border-(--color-border-default) px-2 py-1.5">
                      {sample === undefined ? (
                        <p className="flex items-center justify-between gap-2 px-1 py-1.5 text-body-sm text-(--color-text-secondary)">
                          No sample data yet. Test this step to load it.
                          <button type="button" onClick={() => onGoTo(i)} className="shrink-0" style={{ color: AP.primary }}>
                            Go to step ↗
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
              <p className="px-1 py-6 text-center text-body-md text-(--color-text-secondary)">The trigger is the first step, so there is no earlier data.</p>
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
            <button type="button" onClick={() => onInsert(token(p))} className="group flex w-full items-center gap-2 rounded-small px-1.5 py-1 text-left text-body-sm hover:bg-[rgba(110,65,226,0.08)]">
              <span className="shrink-0 font-medium text-(--color-text-primary)">{String(k)}</span>
              <span className="min-w-0 flex-1 truncate text-(--color-text-secondary)">{leaf ? String(v) : Array.isArray(v) ? `${v.length} items` : ""}</span>
              <span className="hidden shrink-0 group-hover:inline" style={{ color: AP.primary }}>
                Insert
              </span>
            </button>
            {!leaf && <Tree value={v} path={p} q={q} onInsert={onInsert} />}
          </li>
        );
      })}
    </ul>
  );
}

function RunResult({ result }: { result: StepRun }) {
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <p className={cn("flex items-center gap-2 rounded-large p-3 text-body-md", result.status === "succeeded" ? "bg-(--color-success-lightest) text-(--color-text-success)" : result.status === "failed" ? "bg-(--color-danger-lightest) text-(--color-text-danger)" : "bg-(--color-neutral-lightest) text-(--color-text-secondary)")}>
        {result.status === "failed" && <CircleAlert className="size-4" />}
        {result.status === "succeeded" ? "Succeeded" : result.status === "failed" ? "Failed" : "Skipped"}
        {result.status !== "skipped" && ` · ${result.ms} ms`}
        {result.attempts && result.attempts > 1 ? ` · ${result.attempts} attempts` : ""}
      </p>
      {result.error && <p className="rounded-medium bg-(--color-danger-lightest) p-3 text-body-sm text-(--color-text-danger)">{result.error}</p>}
      {result.input !== undefined && (
        <section>
          <h3 className="mb-1.5 text-body-md font-medium text-(--color-text-primary)">Input</h3>
          <div className="max-h-72 overflow-auto rounded-medium border border-(--color-border-default) bg-(--color-neutral-lightest) p-3 font-mono text-[12px] leading-5">
            <JsonView value={result.input} />
          </div>
        </section>
      )}
      {result.output !== undefined && (
        <section>
          <h3 className="mb-1.5 text-body-md font-medium text-(--color-text-primary)">Output</h3>
          <div className="max-h-96 overflow-auto rounded-medium border border-(--color-border-default) bg-(--color-neutral-lightest) p-3 font-mono text-[12px] leading-5">
            <JsonView value={result.output} />
          </div>
        </section>
      )}
    </div>
  );
}

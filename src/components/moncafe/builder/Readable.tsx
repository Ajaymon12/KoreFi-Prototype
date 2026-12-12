"use client";
// Plain-English views of a step's data, in KoreFi's own style: what a step worked from and what it came back
// with, read as labelled lines, short tables and paragraphs instead of a JSON tree. The raw data stays one
// click away ("Show raw data") for when something needs debugging.
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Op, Step } from "@/lib/moncafe/pieces";
import { JsonView } from "./ui";

// Labels for keys the engine uses that don't read well on their own.
const LABELS: Record<string, string> = {
  fmt: "Summary",
  dayNote: "Note",
  dayLabel: "Day",
  compareLabel: "Compared with",
  compareDay: "Compared with",
  kept: "Kept after fees",
  net: "Net sales",
  pct: "Percent",
  ms: "Time taken",
  auth: "Connection",
  chat_id: "Chat",
  text: "Text",
  heard: "Heard",
};

export function humanize(key: string | number): string {
  if (typeof key === "number") return `#${key + 1}`;
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Turns {{step_1['rows']}} into “rows from 2. Read yesterday's Toast sales”, so a field reads as a sentence. */
export function plainRefs(text: string, steps: Step[]): string {
  return text.replace(/\{\{\s*([\w]+)((?:\[[^\]]+\])*)\s*\}\}/g, (_, ref: string, path: string) => {
    const i = ref === "trigger" ? 0 : steps.findIndex((s) => s.name === ref);
    const where = i >= 0 && steps[i] ? `“${i + 1}. ${steps[i].displayName}”` : ref === "trigger" ? "the trigger" : `step ${ref.replace("step_", "")}`;
    const keys = [...path.matchAll(/\[['"]?([^'"\]]+)['"]?\]/g)].map((m) => m[1]).filter((k) => !/^\d+$/.test(k));
    return keys.length ? `${keys.map((k) => humanize(k).toLowerCase()).join(" › ")} from ${where}` : `everything from ${where}`;
  });
}

// ───────── References as plain words, for editing ─────────

const REF = /\{\{\s*([\w]+)((?:\[[^\]]+\])*)\s*\}\}/g;
const OPEN = "⟦";
const CLOSE = "⟧";

/** Where a reference points: the step's number and name, and the field's words ("Week"). */
export function refParts(token: string, steps: Step[]): { step: number | null; stepName: string; field: string } | null {
  const m = new RegExp(REF.source).exec(token);
  if (!m) return null;
  const i = m[1] === "trigger" ? 0 : steps.findIndex((s) => s.name === m[1]);
  const keys = [...m[2].matchAll(/\[['"]?([^'"\]]+)['"]?\]/g)].map((k) => k[1]).filter((k) => !/^\d+$/.test(k));
  const field = keys.length ? keys.slice(-2).map((k) => humanize(k)).join(" › ") : "Everything";
  return { step: i >= 0 ? i + 1 : null, stepName: i >= 0 && steps[i] ? steps[i].displayName : m[1], field };
}

/**
 * A field's text with each {{step_N['key']}} written as ⟦Week · step 9⟧, plus the map back to the code. Editing
 * happens on the plain text; fromPlain puts the code back, so a label the owner leaves whole keeps working.
 */
export function toPlain(text: string, steps: Step[]): { text: string; map: Record<string, string> } {
  const map: Record<string, string> = {};
  const out = text.replace(REF, (token: string) => {
    const p = refParts(token, steps);
    let label = p ? `${p.field} · ${p.step === 1 ? "trigger" : p.step ? `step ${p.step}` : p.stepName}` : token;
    for (let n = 2; map[label] && map[label] !== token; n++) label = `${label.replace(/ #\d+$/, "")} #${n}`;
    map[label] = token;
    return `${OPEN}${label}${CLOSE}`;
  });
  return { text: out, map };
}

export function fromPlain(text: string, map: Record<string, string>): string {
  return text.replace(/⟦([^⟦⟧]*)⟧/g, (whole, label: string) => map[label] ?? whole);
}

/** Backspace just after a ⟦label⟧ removes the whole label, like deleting a chip. Returns the new text and cursor. */
export function deleteLabelBefore(text: string, at: number): { text: string; at: number } | null {
  if (text[at - 1] !== CLOSE) return null;
  const start = text.lastIndexOf(OPEN, at - 1);
  if (start < 0) return null;
  return { text: text.slice(0, start) + text.slice(at), at: start };
}

/** The steps a field's references come from, for the line under it. */
export function refSteps(text: string, steps: Step[]): string[] {
  const seen = new Map<number, string>();
  for (const m of text.matchAll(REF)) {
    const p = refParts(m[0], steps);
    if (p?.step) seen.set(p.step, p.step === 1 ? `trigger is “${p.stepName}”` : `step ${p.step} is “${p.stepName}”`);
  }
  return [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

/** A piece's description without the developer notes (“Output: {{step_N[…]}}”). */
export function plainBlurb(blurb: string): string {
  return blurb
    .replace(/\s*Output:[\s\S]*$/, "")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isFlat = (v: unknown) => isRecord(v) && Object.values(v).every((x) => x === null || typeof x !== "object");

function Value({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") return <span className="text-(--color-text-tertiary)">Nothing</span>;
  if (typeof value === "boolean") return <>{value ? "Yes" : "No"}</>;
  if (typeof value === "number") return <span className="tabular-nums">{value.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>;
  return <>{String(value)}</>;
}

const long = (v: unknown) => typeof v === "string" && (v.length > 48 || v.includes("\n"));

/** One labelled line, a paragraph, a short table or a group, depending on what the value is. */
function Item({ label, value: given, steps, depth }: { label: string; value: unknown; steps: Step[]; depth: number }) {
  const [open, setOpen] = useState(depth === 0 && !Array.isArray(given));
  const value = typeof given === "string" && given.includes("{{") ? plainRefs(given, steps) : given;

  if (long(value))
    return (
      <div className="py-2">
        <dt className="mb-1 text-body-sm text-(--color-text-secondary)">{label}</dt>
        <dd className="text-body-md leading-6 whitespace-pre-line text-(--color-text-primary)">{String(value)}</dd>
      </div>
    );

  if (value === null || typeof value !== "object")
    return (
      <div className="flex items-baseline justify-between gap-4 py-2">
        <dt className="shrink-0 text-body-sm text-(--color-text-secondary)">{label}</dt>
        <dd className="min-w-0 text-right text-body-md break-words text-(--color-text-primary)">
          <Value value={value} />
        </dd>
      </div>
    );

  const arr = Array.isArray(value);
  const count = arr ? value.length : Object.keys(value).length;
  const summary = arr ? `${count.toLocaleString("en-US")} ${count === 1 ? "row" : "rows"}` : `${count} ${count === 1 ? "detail" : "details"}`;
  return (
    <div className="py-1">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-1.5 rounded-small py-1 text-left hover:text-(--color-text-clickable)">
        {open ? <ChevronDown className="size-3.5 shrink-0 text-(--color-text-tertiary)" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0 text-(--color-text-tertiary)" aria-hidden />}
        <span className="flex-1 text-body-md font-medium text-(--color-text-primary)">{label}</span>
        <span className="text-body-sm text-(--color-text-secondary)">{summary}</span>
      </button>
      {open && (
        <div className="mt-1 ml-[7px] border-l border-(--color-border-default) pl-3">
          {arr ? <Rows rows={value} steps={steps} depth={depth} /> : <Details value={value as Record<string, unknown>} steps={steps} depth={depth + 1} />}
        </div>
      )}
    </div>
  );
}

/** Lists of flat rows (sheet rows, outlets, channels) read best as a small table; the first few are enough. */
function Rows({ rows, steps, depth }: { rows: unknown[]; steps: Step[]; depth: number }) {
  const SHOW = 5;
  if (!rows.length) return <p className="py-2 text-body-sm text-(--color-text-secondary)">No rows.</p>;
  if (rows.every(isFlat)) {
    const cols = [...new Set(rows.slice(0, SHOW).flatMap((r) => Object.keys(r as object)))].slice(0, 4);
    return (
      <div className="py-1">
        <div className="overflow-x-auto rounded-medium border border-(--color-border-default)">
          <table className="w-full text-body-sm">
            <thead className="bg-(--color-neutral-lightest) text-(--color-text-secondary)">
              <tr>
                {cols.map((c) => (
                  <th key={c} scope="col" className="px-2.5 py-1.5 text-left font-medium whitespace-nowrap">
                    {humanize(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, SHOW).map((r, i) => (
                <tr key={i} className="border-t border-(--color-border-default)">
                  {cols.map((c) => (
                    <td key={c} className="max-w-[140px] truncate px-2.5 py-1.5 text-(--color-text-primary)">
                      <Value value={(r as Record<string, unknown>)[c]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > SHOW && <p className="pt-1.5 text-body-sm text-(--color-text-secondary)">Showing {SHOW} of {rows.length.toLocaleString("en-US")}.</p>}
      </div>
    );
  }
  if (rows.every((r) => r === null || typeof r !== "object")) return <p className="py-2 text-body-md text-(--color-text-primary)">{rows.map(String).join(", ")}</p>;
  return (
    <dl>
      {rows.slice(0, SHOW).map((r, i) => (
        <Item key={i} label={humanize(i)} value={r} steps={steps} depth={depth + 1} />
      ))}
    </dl>
  );
}

function Details({ value, steps, depth, props }: { value: Record<string, unknown>; steps: Step[]; depth: number; props?: Op["props"] }) {
  // Readable bits first: the AI's text and the ready-made summary, then single values, then lists.
  const rank = (k: string, v: unknown) => (k === "text" || k === "fmt" ? 0 : v === null || typeof v !== "object" ? 1 : 2);
  const entries = Object.entries(value).sort(([a, x], [b, y]) => rank(a, x) - rank(b, y));
  return (
    <dl className={cn(depth === 0 && "divide-y divide-(--color-border-default)")}>
      {entries.map(([k, v]) => (
        <Item key={k} label={props?.find((p) => p.key === k)?.label ?? humanize(k)} value={v} steps={steps} depth={depth} />
      ))}
    </dl>
  );
}

/** A step's input or output in plain English, with the raw data behind a disclosure. */
export function Readable({ value, steps, props }: { value: unknown; steps: Step[]; props?: Op["props"] }) {
  const [raw, setRaw] = useState(false);
  return (
    <div>
      {isRecord(value) ? (
        <Details value={value} steps={steps} depth={0} props={props} />
      ) : Array.isArray(value) ? (
        <Rows rows={value} steps={steps} depth={0} />
      ) : (
        <dl>
          <Item label="Result" value={value} steps={steps} depth={0} />
        </dl>
      )}
      <button type="button" onClick={() => setRaw((r) => !r)} className="mt-2 text-body-sm text-(--color-text-secondary) underline-offset-2 hover:text-(--color-text-primary) hover:underline">
        {raw ? "Hide raw data" : "Show raw data"}
      </button>
      {raw && (
        <div className="mt-2 max-h-72 overflow-auto rounded-medium bg-(--color-neutral-lightest) p-3 font-mono text-[12px] leading-5">
          <JsonView value={value} />
        </div>
      )}
    </div>
  );
}

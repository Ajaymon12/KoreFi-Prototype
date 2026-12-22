// Which steps of a Mon' Cafe agent need which. The stored flow stays a plain list (Activepieces' model); the graph is
// worked out from the data each step uses, so the canvas and the engine always agree with the fields:
//  - a step depends on every earlier step its settings reference ({{step_2['rows']}}, {{trigger[...]}});
//  - a step that references nothing: a reader (Sheets, KoreFi reports, an HTTP GET) needs only the trigger, so it
//    starts straight away beside the other readers; anything else (Telegram, dashboard, AI, …) waits for the step
//    before it in the list, so a new blank step stays where it was added.
// Steps on the same level run at the same time (engine.ts) and share a column on the canvas (Canvas.tsx).
import type { Step } from "./pieces";

const REF = /\{\{\s*(trigger|step_\d+|new_\d+)/g;

function isReader(s: Step): boolean {
  const k = `${s.piece}/${s.op}`;
  if (k === "google-sheets/get_rows" || k === "google-sheets/get_staff_records" || k === "korefi/get_sales" || k === "korefi/get_chargebacks" || k === "korefi/get_timesheets" || k === "korefi/get_app_payouts" || k === "korefi/get_pos_orders") return true;
  return k === "http/send_request" && String(s.input.method ?? "GET").toUpperCase() === "GET";
}

/** Each step's dependencies (names of earlier steps), in list order. The trigger has none. */
export function dependsOn(steps: Step[]): string[][] {
  return steps.map((s, i) => {
    if (i === 0) return [];
    const earlier = new Set(steps.slice(0, i).map((x) => x.name));
    const refs = [...new Set([...JSON.stringify(s.input).matchAll(REF)].map((m) => m[1]))].filter((n) => earlier.has(n));
    if (refs.length) return refs;
    return [isReader(s) ? steps[0].name : steps[i - 1].name];
  });
}

/** Column of each step: the trigger is 0, everything else is one past its furthest dependency. */
export function levels(steps: Step[], deps = dependsOn(steps)): number[] {
  const at = new Map<string, number>();
  return steps.map((s, i) => {
    const l = i === 0 ? 0 : 1 + Math.max(0, ...deps[i].map((d) => at.get(d) ?? 0));
    at.set(s.name, l);
    return l;
  });
}

/** Every step `name` needs, directly or not (not including itself). */
export function ancestors(name: string, steps: Step[], deps = dependsOn(steps)): Set<string> {
  const idx = new Map(steps.map((s, i) => [s.name, i]));
  const out = new Set<string>();
  const walk = (n: string) => {
    for (const d of deps[idx.get(n) ?? -1] ?? []) {
      if (out.has(d)) continue;
      out.add(d);
      walk(d);
    }
  };
  walk(name);
  return out;
}

/** The dependencies worth drawing: only those on the furthest level (AI → Dashboard, not also P&L → Dashboard). */
export function drawnDeps(steps: Step[], deps = dependsOn(steps), lv = levels(steps, deps)): string[][] {
  const lvOf = new Map(steps.map((s, i) => [s.name, lv[i]]));
  return deps.map((ds) => {
    const top = Math.max(-1, ...ds.map((d) => lvOf.get(d) ?? 0));
    return ds.filter((d) => lvOf.get(d) === top);
  });
}

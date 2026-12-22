// Editing an agent's steps by chat (builder/EditChat, server/flowChat): what the chat sends back, and the list of
// changes the owner reads before applying them. The list is worked out from the steps, never from the AI's words.
import { accessOf } from "./access";
import { APPROVER_KEY, checkWords, missing, onlyIf, opOf, type Step } from "./pieces";

/** `steps`: the whole list with the changes made, or null when the chat only answered. Nothing is saved by it. */
export type FlowEditReply = { text: string; steps: Step[] | null };

export type FieldChange = { label: string; from: string; to: string };
export type StepChange = {
  kind: "added" | "changed" | "removed" | "moved";
  name: string;
  title: string;
  fields: FieldChange[];
  /** Required settings still empty, for the owner to fill in. */
  needs: string[];
  /** Who it sends to: Publish asks the owner to approve it. */
  sends?: string;
};

const words = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Every setting of a step as label → what the owner reads. */
function settingsOf(s: Step, trigger: boolean): Map<string, FieldChange["label"] | string> {
  const out = new Map<string, string>();
  const props = [...(opOf(s.piece, s.op, trigger)?.props ?? []), { key: APPROVER_KEY, label: "Who checks it first", type: "text" as const }];
  for (const p of props) {
    const raw = words(s.input[p.key]);
    out.set(p.label, "options" in p && p.options ? (p.options.find((o) => o.value === raw)?.label ?? raw) : raw);
  }
  const only = onlyIf(s.input);
  out.set("Runs only if", only ? `${words(only.value)} ${checkWords(only)}` : "");
  // A setting no form shows still counts as a change.
  const known = new Set(props.map((p) => p.key));
  for (const [k, v] of Object.entries(s.input)) if (!known.has(k) && !k.startsWith("_if_")) out.set(k, words(v));
  out.set("What it's for", s.description ?? "");
  out.set("Stage", s.group ?? "");
  out.set("If it fails", s.continueOnFailure ? "Keep going" : "Stop");
  out.set("Try again first", s.retry ? "Yes" : "No");
  return out;
}

export function stepChanges(before: Step[], after: Step[]): StepChange[] {
  const out: StepChange[] = [];
  const was = new Map(before.map((s) => [s.name, s]));
  const now = new Set(after.map((s) => s.name));
  const about = (s: Step, i: number) => ({ name: s.name, title: s.displayName, needs: missing(s, i === 0), sends: accessOf(s).sends });
  after.forEach((s, i) => {
    const b = was.get(s.name);
    const to = settingsOf(s, i === 0);
    if (!b) return out.push({ kind: "added", ...about(s, i), fields: [...to].filter(([l, v]) => v && l !== "If it fails" && l !== "Try again first").map(([label, v]) => ({ label, from: "", to: v })) });
    const from = settingsOf(b, i === 0);
    const fields: FieldChange[] = [];
    if (b.displayName !== s.displayName) fields.push({ label: "Name", from: b.displayName, to: s.displayName });
    if (b.piece !== s.piece || b.op !== s.op) fields.push({ label: "What it does", from: opOf(b.piece, b.op, i === 0)?.title ?? b.op, to: opOf(s.piece, s.op, i === 0)?.title ?? s.op });
    for (const label of new Set([...from.keys(), ...to.keys()])) if ((from.get(label) ?? "") !== (to.get(label) ?? "")) fields.push({ label, from: from.get(label) ?? "", to: to.get(label) ?? "" });
    if (fields.length) out.push({ kind: "changed", ...about(s, i), fields });
  });
  for (const s of before) if (!now.has(s.name)) out.push({ kind: "removed", name: s.name, title: s.displayName, fields: [], needs: [] });

  // Steps in both lists, in a new order: the one step that moved, or every step out of place.
  const a = before.filter((s) => now.has(s.name)).map((s) => s.name);
  const b = after.filter((s) => was.has(s.name)).map((s) => s.name);
  if (a.join() !== b.join()) {
    const one = b.find((n) => a.filter((x) => x !== n).join() === b.filter((x) => x !== n).join());
    for (const n of one ? [one] : b.filter((x, i) => a[i] !== x)) {
      const i = after.findIndex((s) => s.name === n);
      out.push({ kind: "moved", name: n, title: after[i].displayName, fields: [{ label: "Place", from: `Step ${before.findIndex((s) => s.name === n) + 1}`, to: `Step ${i + 1}` }], needs: [] });
    }
  }
  return out;
}

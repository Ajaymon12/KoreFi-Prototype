// Changing a workflow's steps from words: the checked tools behind "Edit with chat" (flowChat) and the Claude connector
// (claude/tools). They change a working copy; whoever made it decides whether it's saved. Each change is checked before
// it counts: the step and its settings exist, a choice is one of the choices, and no step ends up using data from a
// step that's gone, runs later or doesn't give it. Server only.
import { DAY_NAMES, SCHEDULE_PARAM, scheduleTrigger, type ChatTool } from "./agent";
import { getKnowledge } from "./knowledge";
import { isDemoOrg } from "./org";
import { accessOf } from "../access";
import { piecesFor } from "../customer";
import { APPROVER_KEY, IF_CHECKS, PIECES, TEMPLATES, checkNeedsCompare, defaultsFor, missing, opOf, withoutOnlyIf, type Op, type Piece, type Prop, type Step } from "../pieces";

const MAX_STEPS = 40;
const REF = /\{\{\s*(trigger|step_\d+|new_\d+)/g;
const EXTRA: Prop[] = [{ key: APPROVER_KEY, label: "Who checks it first", type: "text" }];

/** "step uses source" for every reference that points at a missing or later step. */
const broken = (steps: Step[]) =>
  steps.flatMap((s, i) => {
    const earlier = new Set(steps.slice(0, i).map((x) => x.name));
    return [...new Set([...JSON.stringify(s.input).matchAll(REF)].map((m) => m[1]))].filter((n) => !earlier.has(n)).map((n) => `“${s.displayName}” (${s.name}) uses data from ${n}`);
  });

const ANY_REF = /\{\{\s*(trigger|step_\w+|new_\d+)((?:\[[^\]]+\])*)\s*\}\}/g;
const refsIn = (input: unknown) => [...(JSON.stringify(input) ?? "").matchAll(ANY_REF)].map((m) => ({ name: m[1], path: m[2].replace(/\\?"/g, "'") }));

/** The data each kind of step is known to give: what its description says, and what KoreFi's own agents read from it. */
const KNOWN = new Map<string, Set<string>>();
const know = (key: string, path: string) => path && KNOWN.set(key, (KNOWN.get(key) ?? new Set()).add(path));
for (const p of PIECES) for (const o of [...p.triggers, ...p.actions]) for (const r of refsIn(o.blurb)) know(`${p.name}/${o.name}`, r.path);
for (const t of TEMPLATES)
  for (const s of t.steps)
    for (const r of refsIn(s.input)) {
      const from = t.steps.find((x) => x.name === r.name);
      if (from) know(`${from.piece}/${from.op}`, r.path);
    }
know("ai/ask", "['text']");
know("ai/agent", "['text']");
know("approval/ask", "['answer']");

/** Paths in a step's last output: ['fmt']['charged'], … (lists stop at the list). */
function pathsOf(v: unknown, at = "", depth = 0): string[] {
  if (!v || typeof v !== "object" || Array.isArray(v) || depth > 3) return at ? [at] : [];
  return [...(at ? [at] : []), ...Object.entries(v).slice(0, 60).flatMap(([k, x]) => pathsOf(x, `${at}['${k}']`, depth + 1))];
}

function clean(prop: Prop, v: unknown): string | number {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") throw new Error(`${prop.key} takes text, not an object.`);
  if (prop.options) {
    const hit = prop.options.find((o) => o.value === String(v)) ?? prop.options.find((o) => o.label.toLowerCase() === String(v).toLowerCase());
    if (!hit) throw new Error(`${prop.key} must be one of: ${prop.options.map((o) => `"${o.value}" (${o.label})`).join(", ")}.`);
    return hit.value;
  }
  if (prop.type === "number" && v !== "") {
    const n = Number(v);
    const [min, max] = prop.key === "hour" ? [0, 23] : prop.key === "minute" ? [0, 59] : prop.key === "day_of_the_month" ? [1, 31] : prop.key === "minutes" ? [1, 10_080] : [-Infinity, Infinity];
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${prop.key} must be a number${Number.isFinite(min) ? ` from ${min} to ${max}` : ""}.`);
    return n;
  }
  // Some models write a line break as the two characters \n.
  const text = String(v).replace(/\\n/g, "\n").slice(0, 8000);
  if (prop.type === "long_text" && /\{\{\s*(trigger|step_\d+|new_\d+)\s*\}\}/.test(text)) throw new Error(`${prop.key} is read by a person, so pick one field of the step, like {{step_3['text']}}, not the whole step.`);
  return text;
}

function withSettings(input: Record<string, unknown>, op: Op, settings: unknown, trigger: boolean): Record<string, unknown> {
  if (settings === undefined || settings === null) return input;
  if (typeof settings !== "object" || Array.isArray(settings)) throw new Error("settings is an object of setting → value.");
  const out = { ...input };
  for (const [k, v] of Object.entries(settings)) {
    const prop = [...op.props, ...(trigger ? [] : EXTRA)].find((p) => p.key === k);
    if (!prop) throw new Error(`${op.title} has no setting called ${k}. It has: ${op.props.map((p) => p.key).join(", ") || "none"}.`);
    if (prop.type === "connection") throw new Error(`${k} is a connection: the owner picks it in the step's settings.`);
    const value = clean(prop, v);
    if (value === "" && (k.startsWith("_") || !prop.required)) delete out[k];
    else out[k] = value;
  }
  return out;
}

/** The checks a form would make: the approver is someone who can be asked. */
function check(s: Step, was: Step | undefined, managers: string[], saidManager: boolean) {
  const changed = (k: string) => s.input[k] !== undefined && s.input[k] !== "" && s.input[k] !== was?.input[k];
  const askable = (v: unknown) => v === "owner" || String(v).includes("{{") || managers.some((m) => m.toLowerCase() === String(v).trim().toLowerCase());
  const people = [APPROVER_KEY, ...(s.piece === "approval" ? ["to"] : [])];
  if (saidManager && people.some((k) => changed(k) && s.input[k] === "owner")) throw new Error(`They said the manager, not the owner. Managers: ${managers.join(", ") || "none are set up"}.${managers.length > 1 ? " Ask which one, and change nothing yet." : ""}`);
  for (const k of people)
    if (changed(k) && !askable(s.input[k])) throw new Error(`${k} must be "owner" or a manager's name: ${managers.join(", ") || "none are set up in My restaurant"}. If it isn't clear which manager, ask the person.`);
  if (changed(APPROVER_KEY) && !accessOf(s).sends) throw new Error(`${APPROVER_KEY} only works on a step that sends something.`);
}

/** The whole "only run this step if" check, or none of it: half a check would let the step run every time. */
function withOnlyIf(s: Step, v: unknown, trigger: boolean): Step {
  if (v === undefined || v === null) return s;
  if (trigger) throw new Error("The first step starts the agent, so it can't have a check.");
  const rest = withoutOnlyIf(s.input);
  const c = v as { value?: unknown; check?: unknown; compare?: unknown };
  if (c.check === "always") return { ...s, input: rest };
  const value = String(c.value ?? "").trim();
  const kind = String(c.check ?? "");
  const compare = String(c.compare ?? "").trim();
  if (!/^\{\{\s*\w+(\[[^\]{}]+\])+\s*\}\}$/.test(value)) throw new Error("only_if.value must be one field of an earlier step, like {{step_3['answer']}}: not the whole step, and nothing else.");
  if (!IF_CHECKS.some((x) => x.value === kind)) throw new Error(`only_if.check must be one of: ${IF_CHECKS.map((x) => x.value).join(", ")}.`);
  if (checkNeedsCompare(kind) && (!compare || compare.includes("{{"))) throw new Error("only_if.compare must be the plain word or number to compare with, like Approve or 10.");
  if ((kind === "more_than" || kind === "less_than") && !Number.isFinite(Number(compare.replace(/[$,%\s]/g, "")))) throw new Error("only_if.compare must be a number for that check.");
  return { ...s, input: { ...rest, _if_value: value, _if_check: kind, ...(checkNeedsCompare(kind) && { _if_compare: compare }) } };
}

/** "Every Friday at 5 PM" for a schedule, as scheduleTrigger names it. */
function scheduleTitle({ piece, op, input }: Step): string | null {
  if (piece !== "schedule") return null;
  if (op === "every_x_minutes") return `Every ${input.minutes ?? 5} minutes`;
  const day = DAY_NAMES[Number(input.day_of_the_week)];
  return scheduleTrigger({ ...input, day, day_of_month: input.day_of_the_month, repeat: op === "every_week" ? "weekly" : op === "every_month" ? "monthly" : "daily" }).displayName;
}

/** Steps chat doesn't add: they only send supplier orders made by the ordering steps, never a message to someone. */
const NOT_ADDED = new Set(["gmail"]);

const props = (op: Op) => op.props.map((p) => `${p.key}${p.required ? "*" : ""}${p.type === "connection" ? " (connection, owner picks)" : p.options ? `=${p.options.map((o) => `${o.value || '""'}:${o.label}`).join("|")}` : p.type === "number" ? " (number)" : ""}${p.hint ? ` [${p.hint}]` : ""}`).join("; ");
const list = (pieces: Piece[]) =>
  pieces.filter((p) => !NOT_ADDED.has(p.name)).flatMap((p) => [...p.triggers.map((o) => ({ p, o, t: true })), ...p.actions.map((o) => ({ p, o, t: false }))])
    .map(({ p, o, t }) => `- ${p.name}/${o.name}${t ? " (start only)" : ""}: ${o.title}. ${o.blurb}${o.props.length ? ` Settings: ${props(o)}` : ""}`)
  .join("\n");
const ALL = list(PIECES);
const FOR_CUSTOMERS = list(piecesFor(true));
/** The step types the current restaurant can use (lib/moncafe/customer). */
export const catalog = () => (isDemoOrg() ? ALL : FOR_CUSTOMERS);
const offered = (piece: string, op: string, trigger: boolean) => !NOT_ADDED.has(piece) && !!piecesFor(!isDemoOrg()).find((p) => p.name === piece)?.[trigger ? "triggers" : "actions"].some((o) => o.name === op);

export const SETTINGS_PARAM = { type: "object", description: "Setting key → new value, only the ones to change. Keys are in the step types list.", additionalProperties: true };
export const NOTE_PARAMS = {
  name: { type: "string", description: "Short title shown on the card." },
  description: { type: "string", description: "One plain sentence: what the step is for. Pass it for a new step, or when the old one is no longer true." },
  stage: { type: "string", description: "The stage it belongs to. Empty to take it out of its stage." },
  keep_going: { type: "boolean", description: "If it fails, the other steps still run." },
  try_again: { type: "boolean", description: "If it fails, try again before giving up." },
  only_if: {
    type: "object",
    description: "Run this step only when a check passes; otherwise it's skipped, with every step that uses it. All parts are needed. check \"always\" takes the check off.",
    properties: {
      value: { type: "string", description: "The data to check: one {{id['field']}} from an earlier step." },
      check: { type: "string", enum: ["always", ...IF_CHECKS.map((c) => c.value)] },
      compare: { type: "string", description: "The plain word or number to compare with." },
    },
    required: ["check"],
  },
};

function withNotes(s: Step, a: Record<string, unknown>): Step {
  const out = { ...s };
  if (typeof a.name === "string" && a.name.trim()) out.displayName = a.name.trim().slice(0, 80);
  if (typeof a.description === "string") {
    if (a.description.trim().length > 200) throw new Error("description is one short sentence for the card. What the step does goes in settings (an AI step's job is its instructions).");
    out.description = a.description.trim() || undefined;
  }
  if (typeof a.stage === "string") out.group = a.stage.trim().slice(0, 60) || undefined;
  if (typeof a.keep_going === "boolean") out.continueOnFailure = a.keep_going;
  if (typeof a.try_again === "boolean") out.retry = a.try_again;
  return out;
}

export type PickConnection = { id: string; name: string; piece: string };
export const CONNECTION_PARAM = { type: "string", description: "Which connected sheet or Telegram bot the step uses: its id from list_integrations." };

/** The step using the connection with this id, if it's the kind the step takes. */
function withConnection(s: Step, id: unknown, all: PickConnection[], trigger: boolean): Step {
  if (id === undefined || id === null || id === "") return s;
  const prop = opOf(s.piece, s.op, trigger)?.props.find((p) => p.type === "connection");
  if (!prop) throw new Error(`“${s.displayName}” doesn't use a connection.`);
  const c = all.find((x) => x.id === id);
  if (!c || c.piece !== s.piece) throw new Error(`That isn't a connection “${s.displayName}” can use. It can use: ${all.filter((x) => x.piece === s.piece).map((x) => `${x.name} (${x.id})`).join(", ") || "none are connected yet"}.`);
  return { ...s, input: { ...s.input, [prop.key]: c.id } };
}

/** The people a step can ask, by name (My restaurant → Managers). */
export const managerNames = async () => (await getKnowledge().catch(() => null))?.managers.map((m) => m.name.trim()).filter(Boolean) ?? [];

/**
 * A working copy of `steps` with the tools that change it. `outputs`: step name → what it last gave. `saidManager`: the
 * person said "the manager", so the owner is refused.
 */
export function stepEditor(steps: Step[], { managers, outputs = {}, saidManager = false, connections = [] }: { managers: string[]; outputs?: Record<string, unknown>; saidManager?: boolean; /** The connections a change may pick from, by id. None: picking is left to the owner. */ connections?: PickConnection[] }) {
  let work = steps;
  const already = new Set(broken(steps));
  const used = new Set(steps.flatMap((s) => refsIn(s.input)).map((r) => r.name + r.path));
  const fieldsOf = (s: Step) => [...new Set([...(KNOWN.get(`${s.piece}/${s.op}`) ?? []), ...pathsOf(outputs[s.name])])].slice(0, 80);
  /** New data the change reads that its step isn't known to give. Where nothing is known, the owner's Run shows it. */
  const madeUp = (next: Step[]) =>
    next.flatMap((s) => refsIn(s.input)).flatMap((r) => {
      const from = next.find((x) => x.name === r.name);
      const fields = from ? fieldsOf(from) : [];
      return !r.path || used.has(r.name + r.path) || !fields.length || fields.includes(r.path) ? [] : [`${r.name} doesn't give ${r.path}. It gives: ${fields.join(", ")}`];
    });
  const find = (id: unknown) => {
    const i = work.findIndex((s) => s.name === String(id));
    if (i < 0) throw new Error(`There is no step with the id ${String(id)}. Ids: ${work.map((s) => s.name).join(", ")}.`);
    return i;
  };
  /** Takes the new list, or refuses it when a step would lose the data it reads. */
  const take = (next: Step[], i: number | null) => {
    const bad = broken(next).filter((b) => !already.has(b));
    if (bad.length) throw new Error(`Not changed: ${bad.join("; ")}, which wouldn't be there before it. Fix that first.`);
    const wrong = madeUp(next);
    if (wrong.length) throw new Error(`Not changed: ${wrong.join("; ")}.`);
    work = next;
    const s = i === null ? null : next[i];
    return { ok: true, ...(s && { id: s.name, number: i! + 1, still_needs: missing(s, i === 0) }) };
  };
  let made = Date.now();

  const tools: ChatTool[] = [
    {
      name: "change_step",
      description: "Change an existing step: its settings, name, description, stage or what happens when it fails. Pass `type` only to turn it into a different kind of step (its old settings go).",
      parameters: { type: "object", properties: { id: { type: "string" }, type: { type: "string", description: "piece/op from the step types list." }, settings: SETTINGS_PARAM, ...NOTE_PARAMS }, required: ["id"] },
      run: async (a) => {
        const i = find(a.id);
        let s = work[i];
        if (a.type && a.type !== `${s.piece}/${s.op}`) {
          const [piece, op] = String(a.type).split("/");
          const o = opOf(piece, op, i === 0);
          if (!o || !offered(piece, op, i === 0)) throw new Error(`${String(a.type)} isn't a ${i === 0 ? "way to start an agent" : "step type"}.`);
          s = { ...s, piece, op, displayName: o.title, input: defaultsFor(o) };
        }
        const o = opOf(s.piece, s.op, i === 0);
        if (!o) throw new Error("This step's type isn't known, so chat can't change it.");
        s = { ...s, input: withSettings(s.input, o, a.settings, i === 0) };
        // The schedule is also the card's title, so the two change together.
        if (i === 0 && JSON.stringify(s.input) !== JSON.stringify(work[0].input)) s = { ...s, displayName: scheduleTitle(s) ?? s.displayName };
        s = withConnection(withNotes(withOnlyIf(s, a.only_if, i === 0), a), a.connection, connections, i === 0);
        check(s, work[i], managers, saidManager);
        return take(work.map((x, j) => (j === i ? s : x)), i);
      },
    },
    {
      name: "set_schedule",
      description: "Make the agent start on a daily, weekly or monthly schedule, or change the one it has.",
      parameters: { type: "object", properties: { schedule: SCHEDULE_PARAM }, required: ["schedule"] },
      run: async (a) => {
        const t = scheduleTrigger((a.schedule ?? {}) as Record<string, unknown>);
        return take([{ ...work[0], displayName: t.displayName, piece: t.piece, op: t.op, input: t.input }, ...work.slice(1)], 0);
      },
    },
    {
      name: "add_step",
      description: "Add a new step after an existing one.",
      parameters: { type: "object", properties: { after_id: { type: "string", description: "The step it goes after." }, type: { type: "string", description: "piece/op from the step types list." }, settings: SETTINGS_PARAM, ...NOTE_PARAMS }, required: ["after_id", "type", "name"] },
      run: async (a) => {
        if (work.length >= MAX_STEPS) throw new Error(`An agent can have up to ${MAX_STEPS} steps.`);
        const i = find(a.after_id);
        const [piece, op] = String(a.type).split("/");
        const o = opOf(piece, op, false);
        if (!o || !offered(piece, op, false)) throw new Error(`${String(a.type)} isn't a step type you can add.`);
        const name = String(a.new_id ?? "") || `new_${++made}`;
        if (!/^new_\d+$/.test(name) || work.some((s) => s.name === name)) throw new Error("new_id must look like new_1 and not be used yet.");
        const s = withConnection(withNotes(withOnlyIf({ name, displayName: o.title, piece, op, input: withSettings(defaultsFor(o), o, a.settings, false) }, a.only_if, false), a), a.connection, connections, false);
        check(s, undefined, managers, saidManager);
        return take([...work.slice(0, i + 1), s, ...work.slice(i + 1)], i + 1);
      },
    },
    {
      name: "remove_step",
      description: "Remove a step.",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async (a) => {
        const i = find(a.id);
        if (i === 0) throw new Error("The first step starts the agent, so it can't be removed. Change it instead.");
        return take(work.filter((_, j) => j !== i), null);
      },
    },
    {
      name: "move_step",
      description: "Move a step to just after another one.",
      parameters: { type: "object", properties: { id: { type: "string" }, after_id: { type: "string" } }, required: ["id", "after_id"] },
      run: async (a) => {
        const i = find(a.id);
        if (i === 0) throw new Error("The first step starts the agent, so it stays first.");
        if (a.id === a.after_id) throw new Error("A step can't go after itself.");
        const s = work[i];
        const rest = work.filter((_, j) => j !== i);
        const at = rest.findIndex((x) => x.name === String(a.after_id));
        if (at < 0) throw new Error(`There is no step with the id ${String(a.after_id)}.`);
        return take([...rest.slice(0, at + 1), s, ...rest.slice(at + 1)], at + 1);
      },
    },
  ];

  /** The steps as the model reads them. Connections are left out: which one a step uses is the owner's to pick. */
  const view = () =>
    work.map((s, i) => {
      const hidden = new Set(opOf(s.piece, s.op, i === 0)?.props.filter((p) => p.type === "connection").map((p) => p.key));
      const picked = connections.find((c) => [...hidden].some((k) => s.input[k] === c.id));
      return { number: i + 1, id: s.name, type: `${s.piece}/${s.op}`, name: s.displayName, description: s.description, stage: s.group, settings: Object.fromEntries(Object.entries(s.input).filter(([k]) => !hidden.has(k))), ...(picked && { connection: { id: picked.id, name: picked.name } }), keep_going: s.continueOnFailure || undefined, try_again: s.retry || undefined, gives: fieldsOf(s) };
    });
  return { tools, view, steps: () => work };
}

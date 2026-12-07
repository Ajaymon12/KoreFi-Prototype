// A KoreFi agent's flow (e.g. Chargeback recovery, Daily P&L): the first ask creates it from its template, published
// and on, so the agent is live from the start; later asks return the same flow. Server only.

import { db } from "./db";
import { fillSheetConnections, type FlowRow } from "./engine";
import { TEMPLATES, fromSteps, toSteps, type FlowDefinition } from "../pieces";

/** A flow whose Google Sheets steps have no sheet (made before the sheets were connected) gets them now. */
async function withSheets(f: FlowRow): Promise<FlowRow> {
  const fill = async (def?: FlowDefinition) => {
    if (!def) return def;
    const steps = toSteps(def);
    const filled = await fillSheetConnections(steps);
    return filled.some((s, i) => s.input.auth !== steps[i].input.auth) ? fromSteps(filled) : def;
  };
  const definition = await fill(f.definition);
  const published = await fill(f.state?.published);
  if (definition === f.definition && published === f.state?.published) return f;
  return db.update<FlowRow>("mc_flows", f.id, { definition, state: { ...f.state, published } });
}

const asks = ((globalThis as unknown as { __moncafeSkillAsks?: Map<string, Promise<FlowRow | null>> }).__moncafeSkillAsks ??= new Map());

/**
 * The agent's flow, created on first ask. Null when the agent has no template (not a live flow yet).
 * Asks made at the same time share one answer, so a page that asks twice can't create two flows.
 */
export function skillFlow(skill: string): Promise<FlowRow | null> {
  const asked = asks.get(skill);
  if (asked) return asked;
  const ask = findOrCreate(skill).finally(() => asks.delete(skill));
  asks.set(skill, ask);
  return ask;
}

async function findOrCreate(skill: string): Promise<FlowRow | null> {
  const existing = (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", order: "created_at.asc" })).find((f) => f.state?.skillId === skill);
  if (existing) return withSheets(existing);
  const t = TEMPLATES.find((x) => x.skillId === skill);
  if (!t) return null;
  const definition = fromSteps(await fillSheetConnections(t.steps));
  const now = new Date().toISOString();
  return db.insert<FlowRow>("mc_flows", { org: "moncafe", name: t.name, enabled: true, definition, state: { skillId: skill, published: definition, publishedAt: now, lastScheduledAt: Date.now() } });
}

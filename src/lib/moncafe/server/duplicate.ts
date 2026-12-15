import { db } from "./db";
import type { FlowRow } from "./engine";

/**
 * A copy of a flow: its latest edits and where the nodes sit. Not what's published or approved, its runs or its
 * dashboard: a copy starts off, and publishing it asks again about every step that messages someone.
 */
export function duplicate(from: FlowRow, name = `Copy of ${from.name}`) {
  const { layout, samples, skillId, copyOf: first } = from.state ?? {};
  return db.insert<FlowRow>("mc_flows", { org: "moncafe", name: name.slice(0, 80), enabled: false, definition: from.definition, state: { copyOf: { id: from.id, skillId: skillId ?? first?.skillId }, ...(layout && { layout }), ...(samples && { samples }) } });
}

import { startingSteps, templatesHere } from "@/lib/moncafe/server/agents";
import { isDemoOrg } from "@/lib/moncafe/server/org";
import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { TEMPLATES, fromSteps } from "@/lib/moncafe/pieces";
import { duplicate } from "@/lib/moncafe/server/duplicate";
import type { FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const rows = await db.select<FlowRow>("mc_flows", { order: "updated_at.desc" });
  return Response.json(rows);
});

/** New flow from a starter template, or a copy of another flow ({ copyOf }). Off until someone publishes it. */
export const POST = handler(async (req: Request) => {
  const { templateId, copyOf } = (await req.json().catch(() => ({}))) as { templateId?: string; copyOf?: string };
  if (copyOf) {
    const from = await db.one<FlowRow>("mc_flows", copyOf);
    if (!from) return Response.json({ error: "Flow not found." }, { status: 404 });
    const copy = await duplicate(from);
    await record(req, { action: "duplicate", text: `Duplicated ${from.name}`, detail: `New agent: ${copy.name}`, flowId: copy.id });
    return Response.json(copy);
  }
  const t = templatesHere().find((x) => x.id === templateId) ?? TEMPLATES[TEMPLATES.length - 1];
  const row = await db.insert<FlowRow>("mc_flows", { name: t.id === "blank" ? (isDemoOrg() ? "Untitled flow" : "Untitled workflow") : t.name, enabled: false, definition: fromSteps(await startingSteps(t)), state: t.skillId ? { skillId: t.skillId } : {} });
  await record(req, { action: "create", text: `Created ${row.name}`, flowId: row.id });
  return Response.json(row);
});

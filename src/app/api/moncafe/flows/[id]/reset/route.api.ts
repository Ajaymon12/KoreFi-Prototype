import { templateSteps } from "@/lib/moncafe/server/agents";
import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { TEMPLATES, fromSteps } from "@/lib/moncafe/pieces";
import { fillSheetConnections, type FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Reset the draft to a template's current steps (keeps runs, samples and what's published until you publish). */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const { templateId } = (await req.json().catch(() => ({}))) as { templateId?: string };
  const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES.find((x) => x.skillId && x.skillId === f.state?.skillId);
  if (!t) return Response.json({ error: "No template for this flow." }, { status: 400 });
  const saved = await db.update<FlowRow>("mc_flows", id, { definition: fromSteps(await fillSheetConnections(templateSteps(t.steps))), updated_at: new Date().toISOString() });
  await record(req, { action: "restore", text: `Reset ${f.name} to its original steps`, flowId: id });
  return Response.json(saved);
});

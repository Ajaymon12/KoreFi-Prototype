import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { TEMPLATES, fromSteps } from "@/lib/moncafe/pieces";
import type { FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/**
 * A KoreFi agent's flow (e.g. Chargeback recovery). The first open creates it from its template, published and on,
 * so the agent is live from the start; later opens return the same flow.
 */
export const POST = handler(async (_req: Request, { params }: Params<"skill">) => {
  const { skill } = await params;
  const existing = (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", order: "created_at.asc" })).find((f) => f.state?.skillId === skill);
  if (existing) return Response.json(existing);
  const t = TEMPLATES.find((x) => x.skillId === skill);
  if (!t) return Response.json({ error: "This agent isn't a live flow yet." }, { status: 404 });
  const definition = fromSteps(t.steps);
  const now = new Date().toISOString();
  return Response.json(await db.insert<FlowRow>("mc_flows", { org: "moncafe", name: t.name, enabled: true, definition, state: { skillId: skill, published: definition, publishedAt: now, lastScheduledAt: Date.now() } }));
});

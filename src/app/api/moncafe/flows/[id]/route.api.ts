import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import type { FlowRow } from "@/lib/moncafe/server/engine";
import type { FlowDefinition } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

export const GET = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  return f ? Response.json(f) : Response.json({ error: "Flow not found." }, { status: 404 });
});

export const PUT = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const body = (await req.json()) as { name?: string; enabled?: boolean; definition?: FlowDefinition };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.name === "string") patch.name = body.name.trim() || "Untitled flow";
  if (body.definition?.trigger) patch.definition = body.definition;
  if (body.enabled === true && !f.state?.published) return Response.json({ error: "Publish the flow before turning it on." }, { status: 400 });
  if (typeof body.enabled === "boolean") {
    patch.enabled = body.enabled;
    // Turning a schedule on doesn't fire runs it "missed" while off.
    if (body.enabled && !f.enabled) patch.state = { ...f.state, lastScheduledAt: Date.now() };
  }
  return Response.json(await db.update<FlowRow>("mc_flows", id, patch));
});

export const DELETE = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  await db.remove("mc_flows", id);
  return new Response(null, { status: 204 });
});

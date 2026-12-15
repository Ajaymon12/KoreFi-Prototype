import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record, recordEdit } from "@/lib/moncafe/server/people";
import type { FlowRow } from "@/lib/moncafe/server/engine";
import { sameFlow, type FlowDefinition } from "@/lib/moncafe/pieces";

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
  const body = (await req.json()) as { name?: string; enabled?: boolean; definition?: FlowDefinition; layout?: Record<string, { x: number; y: number }>; base?: string };
  // `base`: when the flow was last changed as the builder knows it. Changed since by someone else: their work stays.
  if (body.base && body.base !== f.updated_at) return Response.json({ error: "Someone else changed this agent after you opened it. Reload the page to see their changes; your last edit wasn't saved.", conflict: true }, { status: 409 });
  // Moving nodes around isn't a change to the agent, so it doesn't count as one.
  const patch: Record<string, unknown> = body.name !== undefined || body.definition || body.enabled !== undefined ? { updated_at: new Date().toISOString() } : {};
  if (typeof body.name === "string") patch.name = body.name.trim() || "Untitled flow";
  if (body.definition?.trigger) patch.definition = body.definition;
  // Canvas node positions: only numbers, kept with the agent (not a change to what it does).
  if (body.layout && typeof body.layout === "object") {
    const layout = Object.fromEntries(Object.entries(body.layout).filter(([, p]) => Number.isFinite(p?.x) && Number.isFinite(p?.y)).slice(0, 200).map(([k, p]) => [k.slice(0, 80), { x: Math.round(p.x), y: Math.round(p.y) }]));
    patch.state = { ...f.state, layout };
  }
  if (body.enabled === true && !f.state?.published) return Response.json({ error: "Publish the flow before turning it on." }, { status: 400 });
  if (typeof body.enabled === "boolean") {
    patch.enabled = body.enabled;
    // Turning a schedule on doesn't fire runs it "missed" while off.
    if (body.enabled && !f.enabled) patch.state = { ...((patch.state as object) ?? f.state), lastScheduledAt: Date.now() };
  }
  const saved = Object.keys(patch).length ? await db.update<FlowRow>("mc_flows", id, patch) : f;
  if (saved.name !== f.name) await record(req, { action: "edit", text: `Renamed ${f.name}`, detail: `Now ${saved.name}`, flowId: id });
  if (!sameFlow(f.definition, saved.definition)) await recordEdit(req, saved, f.definition, saved.definition);
  if (saved.enabled !== f.enabled) await record(req, { action: saved.enabled ? "on" : "off", text: `${saved.enabled ? "Turned on" : "Paused"} ${saved.name}`, flowId: id });
  return Response.json(saved);
});

export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  await db.remove("mc_flows", id);
  await record(req, { action: "delete", text: `Deleted ${f.name}` });
  return new Response(null, { status: 204 });
});

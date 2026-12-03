import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { missing, toSteps } from "@/lib/moncafe/pieces";
import type { FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Publish: the draft becomes the version that runs on its own, and the flow turns on (as in Activepieces). */
export const POST = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const incomplete = toSteps(f.definition).filter((s, i) => missing(s, i === 0).length);
  if (incomplete.length) return Response.json({ error: `Complete ${incomplete.length} step${incomplete.length > 1 ? "s" : ""} first: ${incomplete.map((s) => s.displayName).join(", ")}.` }, { status: 400 });
  const now = new Date().toISOString();
  // A newly published schedule waits for its next time instead of running the one it "missed".
  const state = { ...f.state, published: f.definition, publishedAt: now, lastScheduledAt: f.enabled ? f.state?.lastScheduledAt : Date.now() };
  return Response.json(await db.update<FlowRow>("mc_flows", id, { state, enabled: true, updated_at: now }));
});

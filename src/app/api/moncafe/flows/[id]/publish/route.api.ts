import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { describeChanges, missing, toSteps, type FlowVersion } from "@/lib/moncafe/pieces";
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
  // Version history: published before history began, the old one is kept as version 1 first.
  const versions: FlowVersion[] = f.state?.versions?.length ? f.state.versions : f.state?.published ? [{ n: 1, at: f.state.publishedAt ?? f.updated_at, note: "Before version history", definition: f.state.published }] : [];
  const next: FlowVersion = { n: (versions[0]?.n ?? 0) + 1, at: now, note: describeChanges(f.state?.published, f.definition), definition: f.definition };
  const state = { ...f.state, published: f.definition, publishedAt: now, lastScheduledAt: f.enabled ? f.state?.lastScheduledAt : Date.now(), versions: [next, ...versions].slice(0, 20) };
  return Response.json(await db.update<FlowRow>("mc_flows", id, { state, enabled: true, updated_at: now }));
});

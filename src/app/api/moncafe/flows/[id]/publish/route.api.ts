import { cantRun } from "@/lib/moncafe/server/ready";
import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record, whoIs } from "@/lib/moncafe/server/people";
import { describeChanges, missing, toSteps, type FlowVersion } from "@/lib/moncafe/pieces";
import type { FlowRow } from "@/lib/moncafe/server/engine";
import { approvalsFor, needsApproval } from "@/lib/moncafe/access";

export const dynamic = "force-dynamic";

/** Publish: the draft becomes the version that runs on its own, and the flow turns on (as in Activepieces).
 *  Steps that send to someone need the owner's approval first: body `{ approve: [step names] }` approves them
 *  as they are now. Without it, 409 lists the steps still to approve. Steps live before approvals began
 *  count as approved until they're changed. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const cant = await cantRun(f.definition, true);
  if (cant) return Response.json({ error: cant }, { status: 400 });
  const incomplete = toSteps(f.definition).filter((s, i) => missing(s, i === 0).length);
  if (incomplete.length) return Response.json({ error: `Complete ${incomplete.length} step${incomplete.length > 1 ? "s" : ""} first: ${incomplete.map((s) => s.displayName).join(", ")}.` }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { approve?: string[] };
  const before = f.state?.approved ?? (f.state?.published ? approvalsFor(f.state.published) : {});
  const pending = needsApproval(f.definition, before).filter((s) => !body.approve?.includes(s.name));
  if (pending.length) return Response.json({ error: `Approve what this agent sends first: ${pending.map((s) => s.displayName).join(", ")}.`, needsApproval: pending.map((s) => s.name) }, { status: 409 });
  const now = new Date().toISOString();
  // A newly published schedule waits for its next time instead of running the one it "missed".
  // Version history: published before history began, the old one is kept as version 1 first.
  const versions: FlowVersion[] = f.state?.versions?.length ? f.state.versions : f.state?.published ? [{ n: 1, at: f.state.publishedAt ?? f.updated_at, note: "Before version history", definition: f.state.published }] : [];
  const me = await whoIs(req);
  const next: FlowVersion = { ...(me?.gate && { by: me.name }), n: (versions[0]?.n ?? 0) + 1, at: now, note: describeChanges(f.state?.published, f.definition), definition: f.definition };
  const state = { ...f.state, published: f.definition, publishedAt: now, lastScheduledAt: f.enabled ? f.state?.lastScheduledAt : Date.now(), versions: [next, ...versions].slice(0, 20), approved: approvalsFor(f.definition) };
  const saved = await db.update<FlowRow>("mc_flows", id, { state, enabled: true, updated_at: now });
  await record(req, { action: "publish", text: `Published ${f.name}`, detail: `Version ${next.n}: ${next.note}`, flowId: id });
  return Response.json(saved);
});

import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import type { FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/**
 * Restore { n }: that published version becomes the draft. What runs on its own doesn't change until Publish, so
 * the owner can look it over (and Publish again makes it a new version, keeping the history straight).
 */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const { n } = (await req.json().catch(() => ({}))) as { n?: number };
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const v = f.state?.versions?.find((x) => x.n === Number(n));
  if (!v) return Response.json({ error: "There's no such version." }, { status: 404 });
  const saved = await db.update<FlowRow>("mc_flows", id, { definition: v.definition, updated_at: new Date().toISOString() });
  await record(req, { action: "restore", text: `Brought back version ${v.n} of ${f.name}`, detail: "As a draft, not live until it's published", flowId: id });
  return Response.json(saved);
});

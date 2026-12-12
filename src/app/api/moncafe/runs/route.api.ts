import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import type { RunView } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

export const GET = handler(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const flowId = q.get("flowId");
  const id = q.get("id");
  const params: Record<string, string> = { order: "started_at.desc", limit: "25" };
  if (flowId) params.flow_id = `eq.${flowId}`;
  if (id) params.id = `eq.${id}`;
  return Response.json(await db.select<RunView>("mc_runs", params));
});

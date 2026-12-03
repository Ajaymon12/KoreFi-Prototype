import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import type { RunView } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

export const GET = handler(async (req: Request) => {
  const flowId = new URL(req.url).searchParams.get("flowId");
  const params: Record<string, string> = { order: "started_at.desc", limit: "25" };
  if (flowId) params.flow_id = `eq.${flowId}`;
  return Response.json(await db.select<RunView>("mc_runs", params));
});

import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import type { RunView } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

/** Supabase returns at most this many rows. */
const MANY = 1000;

export const GET = handler(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  // Settings → Activity: a count of runs, so without their steps.
  const days = Math.min(Number(q.get("days")) || 0, 90);
  if (days > 0) {
    const runs = await db.select<RunView>("mc_runs", { select: "id,flow_id,status,started_at", started_at: `gte.${new Date(Date.now() - days * 86_400_000).toISOString()}`, order: "started_at.desc", limit: String(MANY) });
    return Response.json({ runs, more: runs.length === MANY });
  }
  const flowId = q.get("flowId");
  const id = q.get("id");
  const params: Record<string, string> = { order: "started_at.desc", limit: "25" };
  if (flowId) params.flow_id = `eq.${flowId}`;
  if (id) params.id = `eq.${id}`;
  return Response.json(await db.select<RunView>("mc_runs", params));
});

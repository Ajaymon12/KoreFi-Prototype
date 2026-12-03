import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { runFlow, type FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Run now: a real run with a sample trigger (a test message for Telegram-triggered flows). Waits for the result. */
export const POST = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  return Response.json(await runFlow(f, "manual"));
});

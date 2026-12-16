import { cantRun } from "@/lib/moncafe/server/ready";
import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { runFlow, type FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Run now: a real run with a sample trigger (a test message for Telegram-triggered flows). Waits for the result. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const cant = await cantRun(f.definition, false);
  if (cant) return Response.json({ error: cant }, { status: 400 });
  // Logged first: a run can message people, so it counts even if it doesn't finish.
  await record(req, { action: "run", text: `Ran ${f.name}`, flowId: id });
  return Response.json(await runFlow(f, "manual"));
});

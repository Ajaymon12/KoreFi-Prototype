import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { testStep, type FlowRow } from "@/lib/moncafe/server/engine";
import type { FlowDefinition } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

/** Test Step: runs the draft (as sent by the builder, saved or not) up to one step and returns its output. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const { definition, step } = (await req.json()) as { definition?: FlowDefinition; step?: string };
  return Response.json(await testStep(f, definition?.trigger ? definition : f.definition, step || "trigger"));
});

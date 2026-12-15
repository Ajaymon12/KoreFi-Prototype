import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { hookPath } from "@/lib/moncafe/server/events";

export const dynamic = "force-dynamic";

/** The flow's private web address (When a Web Request Arrives), for the step panel to show and copy. Anyone who has it can start the flow, so not for viewers. */
export const GET = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  // The key works for anyone who has it, so it's only made for an agent of their own.
  if (!(await db.one("mc_flows", id))) return Response.json({ error: "Flow not found." }, { status: 404 });
  return Response.json({ path: hookPath(id) });
}, "editor");

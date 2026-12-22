import { disconnect } from "@/lib/moncafe/server/claude/auth";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record, whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Disconnects one of your own. Its tokens stop working straight away. */
export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const me = await whoIs(req);
  if (!me?.gate || !(await disconnect(me.email, (await params).id))) return Response.json({ error: "That connection is already gone." }, { status: 404 });
  await record(req, { action: "integration", text: "Disconnected their Claude" }, me);
  return new Response(null, { status: 204 });
}, "viewer");

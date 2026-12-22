import { linksOf } from "@/lib/moncafe/server/claude/auth";
import { handler } from "@/lib/moncafe/server/http";
import { whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Your own Claude connections. */
export const GET = handler(async (req: Request) => {
  const me = await whoIs(req);
  return Response.json(me?.gate ? await linksOf(me.email) : []);
});

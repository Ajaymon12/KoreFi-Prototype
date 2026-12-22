// Who may use the practice stock count: anyone on this computer, or Mon' Cafe's own logins on a hosted site. Server only.
import { gateEnabled } from "@/lib/gate";
import { DEMO_ORG } from "./org";
import { whoIs } from "./people";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function practiceGuard(req: Request): Promise<Response | null> {
  if (!gateEnabled()) return LOCAL.test(req.headers.get("host") ?? "") ? null : Response.json({ error: "Sign-in isn't set up on this site." }, { status: 503 });
  const me = await whoIs(req);
  if (!me) return Response.json({ error: "Sign in required." }, { status: 401 });
  // The practice list is Mon' Cafe's, and other restaurants shouldn't use up its voice limit.
  return me.org.id === DEMO_ORG.id ? null : Response.json({ error: "The stock count isn't ready for your restaurant yet." }, { status: 403 });
}

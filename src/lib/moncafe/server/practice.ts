// Who may use the practice stock count: anyone on this computer, or signed in on a hosted site. Server only.
import { gateEnabled } from "@/lib/gate";
import { whoIs } from "./people";

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function practiceGuard(req: Request): Promise<Response | null> {
  if (!gateEnabled()) return LOCAL.test(req.headers.get("host") ?? "") ? null : Response.json({ error: "Sign-in isn't set up on this site." }, { status: 503 });
  const me = await whoIs(req);
  return me ? null : Response.json({ error: "Sign in required." }, { status: 401 });
}

import { handler } from "@/lib/moncafe/server/http";
import { approve, backTo, badAuthorize, originOf, type AuthorizeParams } from "@/lib/moncafe/server/claude/auth";
import { whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** The /connect page's answer: { allow, …Claude's request } → where to send the person next. Any role may connect. */
export const POST = handler(async (req: Request) => {
  // Only our own page may answer for them.
  if (req.headers.get("origin") !== originOf(req) || !req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Open this from KoreFi." }, { status: 403 });
  const me = await whoIs(req);
  if (!me?.gate) return Response.json({ error: "KoreFi's sign-in is off here, so Claude can't connect. Use the shared link." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const get = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  const p: AuthorizeParams = { client_id: get("client_id"), redirect_uri: get("redirect_uri"), response_type: get("response_type"), code_challenge: get("code_challenge"), code_challenge_method: get("code_challenge_method"), state: get("state"), resource: get("resource") };
  const bad = badAuthorize(p, req);
  if (bad) return Response.json({ error: bad }, { status: 400 });
  // `check`: the page only wants to know the request is sound before it asks.
  if (body.check === true) return Response.json({ ok: true });
  return Response.json({ next: body.allow === true ? backTo(p, { code: await approve(req, me, p) }) : backTo(p, { error: "access_denied" }) });
}, "viewer");

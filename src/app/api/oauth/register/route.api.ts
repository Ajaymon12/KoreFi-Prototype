import { gateEnabled } from "@/lib/gate";
import { allowedRedirect, makeClient } from "@/lib/moncafe/server/claude/auth";

export const dynamic = "force-dynamic";

/** Claude registering itself (RFC 7591). Only Claude's own return addresses are accepted, and nothing is stored. */
export async function POST(req: Request) {
  if (!gateEnabled()) return Response.json({ error: "temporarily_unavailable" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { redirect_uris?: unknown };
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > 5 || !uris.every(allowedRedirect)) return Response.json({ error: "invalid_redirect_uri", error_description: "Only Claude can connect to KoreFi." }, { status: 400 });
  return Response.json({ client_id: makeClient(uris), client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

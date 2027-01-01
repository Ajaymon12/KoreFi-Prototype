import { gateEnabled } from "@/lib/gate";
import { guard } from "@/lib/moncafe/server/http";
import { redeemCode, renew } from "@/lib/moncafe/server/claude/auth";
import { withOrg } from "@/lib/moncafe/server/org";
import { record } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

const no = (error: string, status = 400) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** A code, or a refresh token, for new tokens. */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  if (!gateEnabled()) return no("temporarily_unavailable", 503);
  const f = new URLSearchParams(await req.text());
  const get = (k: string) => f.get(k) ?? "";
  try {
    if (get("grant_type") === "authorization_code") {
      const r = await redeemCode({ code: get("code"), client_id: get("client_id"), redirect_uri: get("redirect_uri"), code_verifier: get("code_verifier") });
      if (!r) return no("invalid_grant");
      await withOrg(r.me.org, () => record(req, { action: "integration", text: "Connected their Claude to KoreFi" }, r.me));
      return Response.json(r.tokens, { headers: { "Cache-Control": "no-store" } });
    }
    if (get("grant_type") === "refresh_token") {
      const t = await renew({ refresh_token: get("refresh_token"), client_id: get("client_id") });
      return t ? Response.json(t, { headers: { "Cache-Control": "no-store" } }) : no("invalid_grant");
    }
    return no("unsupported_grant_type");
  } catch (e) {
    console.error("[claude]", e);
    return no("server_error", 500);
  }
}

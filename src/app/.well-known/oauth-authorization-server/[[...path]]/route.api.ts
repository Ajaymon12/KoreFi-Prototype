import { originOf, SCOPE } from "@/lib/moncafe/server/claude/auth";

export const dynamic = "force-dynamic";

/** The sign-in's addresses (RFC 8414). */
export function GET(req: Request) {
  const o = originOf(req);
  return Response.json({ issuer: o, authorization_endpoint: `${o}/connect`, token_endpoint: `${o}/api/oauth/token`, registration_endpoint: `${o}/api/oauth/register`, scopes_supported: [SCOPE], response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"] });
}

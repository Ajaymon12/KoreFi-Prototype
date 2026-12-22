import { mcpUrl, originOf, SCOPE } from "@/lib/moncafe/server/claude/auth";

export const dynamic = "force-dynamic";

/** Tells Claude where to sign in for the connector (RFC 9728). */
export const GET = (req: Request) => Response.json({ resource: mcpUrl(req), authorization_servers: [originOf(req)], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "KoreFi" });

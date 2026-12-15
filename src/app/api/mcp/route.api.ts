import { gateEnabled } from "@/lib/gate";
import { guard } from "@/lib/moncafe/server/http";
import { originOf, personOfToken, SCOPE } from "@/lib/moncafe/server/claude/auth";
import { withOrg } from "@/lib/moncafe/server/org";
import { callTool, instructionsFor, ToolError, toolsFor } from "@/lib/moncafe/server/claude/tools";

export const dynamic = "force-dynamic";

/** Newest first. A client asking for another gets the newest. */
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_BODY = 500_000;

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

/**
 * The Claude connector: an MCP server over Streamable HTTP, without sessions, so any server can answer any request.
 * Signing in is server/claude/auth; what it can do is server/claude/tools.
 */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  // With sign-in off everyone would be an admin, so the connector is off too.
  if (!gateEnabled()) return Response.json({ error: "The Claude connector needs KoreFi's sign-in to be on." }, { status: 503 });
  const me = await personOfToken(req).catch((e) => (console.error("[claude]", e), null));
  if (!me)
    return Response.json({ error: "Sign in required." }, { status: 401, headers: { "WWW-Authenticate": `Bearer resource_metadata="${originOf(req)}/.well-known/oauth-protected-resource/api/mcp", scope="${SCOPE}"` } });

  const raw = await req.text();
  let m: Rpc;
  try {
    m = JSON.parse(raw.length > MAX_BODY ? "" : raw) as Rpc;
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not valid JSON, or too long." } }, { status: 400 });
  }
  if (!m || Array.isArray(m) || m.jsonrpc !== "2.0") return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one JSON-RPC 2.0 message." } }, { status: 400 });
  // Notifications, and answers to requests we never send.
  if (m.id === undefined || m.id === null || !m.method) return new Response(null, { status: 202 });
  const ok = (result: unknown) => Response.json({ jsonrpc: "2.0", id: m.id, result });

  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      return ok({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "korefi", title: "KoreFi", version: "1.0.0" }, instructions: instructionsFor(me.org.name) });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: toolsFor(me) });
    case "tools/call": {
      const args = m.params?.arguments;
      try {
        return ok({ content: [{ type: "text", text: await withOrg(me.org, () => callTool(String(m.params?.name ?? ""), args && typeof args === "object" ? (args as Record<string, unknown>) : {}, req, me)) }] });
      } catch (e) {
        if (!(e instanceof ToolError)) console.error("[claude]", e);
        return ok({ isError: true, content: [{ type: "text", text: e instanceof ToolError ? e.message : "KoreFi couldn't do that just now. Try again in a minute." }] });
      }
    }
    default:
      return Response.json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Unknown method ${m.method}.` } });
  }
}

/** No server-sent stream and no sessions to end. */
const no = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export { no as GET, no as DELETE };

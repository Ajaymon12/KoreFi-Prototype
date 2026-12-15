import { timingSafeEqual } from "node:crypto";
import { withOrg } from "@/lib/moncafe/server/org";
import { orgById } from "@/lib/moncafe/server/orgs";
import { dbConfigured, everyOrg } from "@/lib/moncafe/server/db";
import { fail } from "@/lib/moncafe/server/http";
import { runFlow, type FlowRow } from "@/lib/moncafe/server/engine";
import { hookKey } from "@/lib/moncafe/server/events";

export const dynamic = "force-dynamic";

/**
 * A flow's private web address (trigger: http → When a Web Request Arrives). Other systems call it, so unlike the
 * other /api/moncafe routes it answers from anywhere; the signed `key` is what lets a call in. It starts the flow's
 * published version with what was sent, and answers at once (202) with the run's id.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return receive(req, (await params).id);
}
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return receive(req, (await params).id);
}

async function receive(req: Request, id: string) {
  try {
    if (!dbConfigured()) return Response.json({ error: "Not set up." }, { status: 503 });
    const url = new URL(req.url);
    const given = Buffer.from(url.searchParams.get("key") ?? "");
    const want = Buffer.from(hookKey(id));
    if (given.length !== want.length || !timingSafeEqual(given, want)) return Response.json({ error: "Wrong or missing key." }, { status: 401 });
    // The address says which agent, and the agent whose it is.
    const [flow] = await everyOrg.select<FlowRow>("mc_flows", { id: `eq.${id}` }).catch(() => []);
    const org = flow && (await orgById(flow.org));
    const t = flow?.state?.published?.trigger.settings;
    if (!flow || !org || t?.pieceName !== "http" || t.triggerName !== "webhook") return Response.json({ error: "No agent listens here." }, { status: 404 });
    if (!flow.enabled) return Response.json({ error: "This agent is switched off." }, { status: 409 });
    const raw = req.method === "GET" ? "" : (await req.text()).slice(0, 200_000);
    let body: unknown = raw;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      // not JSON: passed on as text
    }
    const query = Object.fromEntries([...url.searchParams].filter(([k]) => k !== "key"));
    const run = withOrg(org, () => runFlow(flow, "webhook", { body, query, receivedAt: new Date().toISOString() }));
    run.catch((e) => console.warn("[moncafe] webhook run failed:", e instanceof Error ? e.message : e));
    return Response.json({ ok: true, started: flow.name }, { status: 202 });
  } catch (e) {
    return fail(e);
  }
}

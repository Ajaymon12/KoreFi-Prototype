import { handler } from "@/lib/moncafe/server/http";
import { chatAgent, type ChatTurn } from "@/lib/moncafe/server/agent";

export const dynamic = "force-dynamic";

/**
 * The KoreFi chat for Mon' Cafe: { text, history } → the agent's reply. It answers from the data tools (every figure
 * checked against them) and builds flows: a draft, switched off, after at most two choice questions.
 */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { text?: string; history?: unknown };
  const text = (body.text ?? "").trim().slice(0, 2000);
  if (!text) return Response.json({ error: "Say what you need." }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is ChatTurn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .slice(-8)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 1200) }));
  return Response.json(await chatAgent(text, history));
});

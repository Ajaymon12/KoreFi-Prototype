import { handler } from "@/lib/moncafe/server/http";
import { record, whoIs } from "@/lib/moncafe/server/people";
import { allows } from "@/lib/moncafe/people";
import { pickedModel } from "@/lib/moncafe/server/chatModels";
import { chatAgent, type ChatTurn } from "@/lib/moncafe/server/agent";
import { cleanBoard } from "@/lib/moncafe/boards";

export const dynamic = "force-dynamic";

/**
 * The KoreFi chat for Mon' Cafe: { text, history, model?, about?, board? } → the agent's reply. It answers from the data tools (every figure
 * checked against them) and builds flows: a draft, switched off, after at most two choice questions.
 */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { text?: string; history?: unknown; model?: unknown; about?: unknown; board?: unknown };
  const text = (body.text ?? "").trim().slice(0, 2000);
  if (!text) return Response.json({ error: "Say what you need." }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is ChatTurn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .slice(-8)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 1200) }));
  // Viewers can ask anything; building and changing flows takes a manager.
  const me = await whoIs(req);
  // The dashboard open beside the chat, when it's one Kori can change.
  const board = cleanBoard(body.board) ?? undefined;
  // The page Kori was opened beside, so "this" means something. Other pages' layouts are fixed, and Kori has to say so.
  const about = typeof body.about === "string" ? body.about.replace(/[^\p{L}\p{N} &'’.,-]/gu, "").trim().slice(0, 80) : "";
  const asked = board ? `${text}\n\n(The dashboard "${board.title}" is open beside the chat: "this" or "here" means it. change_dashboard changes it.)` : about ? `${text}\n\n(Asked from the "${about}" page: "this" or "here" means that page. You can't change how the page looks; if asked to, say so plainly.)` : text;
  const reply = await chatAgent(asked, history, new Date(), !!me && allows(me, "editor"), pickedModel(req, body.model), board);
  if (reply.flow) await record(req, { action: "edit", text: `Used chat to build or change ${reply.flow.name}`, detail: reply.flow.runs, flowId: reply.flow.id });
  return Response.json(reply);
}, "viewer");

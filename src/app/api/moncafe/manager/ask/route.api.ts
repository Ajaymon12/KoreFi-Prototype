import { chatModelId, hearingId } from "@/lib/moncafe/models";
import { allows, type Me } from "@/lib/moncafe/people";
import type { Turn } from "@/lib/moncafe/server/assistant";
import { dbConfigured } from "@/lib/moncafe/server/db";
import { hearWith } from "@/lib/moncafe/server/hearing";
import { fail, handler } from "@/lib/moncafe/server/http";
import { getKnowledge, STARTER } from "@/lib/moncafe/server/knowledge";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { whoIs } from "@/lib/moncafe/server/people";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { askSchedule } from "@/lib/moncafe/server/scheduleChat";
import { stockNow } from "@/lib/moncafe/server/stock";
import { answerStock } from "@/lib/moncafe/server/stockChat";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The manager's chats, at their own outlets only. A form with `audio`, and the `model` to hear it with → { heard }; or
 * `text`, the `chat` (shifts or stock), the `chatModel` and the `history` → { text, buttons? }. Changes nothing: a change
 * comes back as buttons. With no database (a developer's copy) only the stock is answered, from the built-in guide.
 */
export async function POST(req: Request) {
  if (dbConfigured()) return saved(req);
  try {
    const blocked = await practiceGuard(req);
    if (blocked) return blocked;
    const me = (await whoIs(req))!;
    return allows(me, "editor") ? await reply(req, me) : Response.json({ error: "Only managers can ask here." }, { status: 403 });
  } catch (e) {
    return fail(e);
  }
}
const saved = handler(async (req) => reply(req, (await whoIs(req))!), "editor");

async function reply(req: Request, me: Me): Promise<Response> {
  const form = await req.formData();
  // Another website must not be able to use a paid model.
  const ours = fromOurPage(req);
  const audio = form.get("audio");
  if (audio instanceof Blob) {
    if (audio.size > 4_000_000) return Response.json({ error: "That was too big. Try a shorter one." }, { status: 413 });
    return Response.json({ heard: await hearWith(ours ? hearingId(form.get("model")) : "free", Buffer.from(await audio.arrayBuffer()), (audio.type || "audio/webm").split(";")[0]) });
  }
  const text = String(form.get("text") ?? "").trim().slice(0, 500);
  if (!text) return Response.json({ error: "Ask a question first." }, { status: 400 });
  const model = ours ? chatModelId(form.get("chatModel")) : "free";
  const history = turns(form.get("history"));
  if (form.get("chat") === "stock") return Response.json({ text: await answerStock(text, history, await stockNow(me.outlets), dbConfigured() ? await getKnowledge() : STARTER, model) });
  if (!dbConfigured()) return Response.json({ error: "The real schedule needs the hosted site." }, { status: 409 });
  const r = await askSchedule(text, history, {}, new Date(), me.outlets, model);
  return Response.json({ text: r.text, buttons: r.buttons });
}

function turns(v: unknown): Turn[] {
  try {
    const l: unknown = JSON.parse(String(v ?? "[]"));
    return Array.isArray(l) ? l.slice(-6).flatMap((t) => (t && typeof t.text === "string" && (t.role === "user" || t.role === "assistant") ? [{ role: t.role, text: t.text.slice(0, 500) } as Turn] : [])) : [];
  } catch {
    return [];
  }
}

import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import type { FlowRow } from "@/lib/moncafe/server/engine";
import type { ChatTurn } from "@/lib/moncafe/server/agent";
import { editFlow } from "@/lib/moncafe/server/flowChat";
import { AiError } from "@/lib/moncafe/server/ai";
import { toSteps, type Step } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

const isStep = (s: unknown): s is Step => {
  const x = s as Step | null;
  return !!x && typeof x === "object" && [x.name, x.displayName, x.piece, x.op].every((v) => typeof v === "string") && !!x.input && typeof x.input === "object";
};

/**
 * "Edit with chat": { text, history, steps } → { text, steps }. `steps` is what's on the builder's canvas, edits and
 * all; the steps that come back are a proposal. Nothing is saved here: Apply saves it through the builder's own save.
 */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { text?: unknown; history?: unknown; steps?: unknown };
  const text = String(body.text ?? "").trim().slice(0, 2000);
  if (!text) return Response.json({ error: "Say what to change." }, { status: 400 });
  if (!Array.isArray(body.steps) || !body.steps.length || body.steps.length > 60 || !body.steps.every(isStep)) return Response.json({ error: "The workflow's steps didn't arrive. Reload the page and try again." }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((t): t is ChatTurn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && !!t.text.trim())
    .slice(-8)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 1200) }));
  // What each step last gave, where the saved agent still has that step in that place.
  const samples = (f.state?.samples ?? {}) as Record<string, unknown>;
  const outputs = Object.fromEntries(toSteps(f.definition).flatMap((s, i) => ((body.steps as Step[])[i]?.piece === s.piece && (body.steps as Step[])[i]?.op === s.op ? [[(body.steps as Step[])[i].name, samples[s.name]]] : [])));
  const ask = () => editFlow({ name: f.name, steps: body.steps as Step[], text, history, outputs });
  const status = (e: unknown) => (e instanceof AiError ? Number(/\b(429|5\d\d)\b/.exec(e.message)?.[1] ?? 0) : 0);
  try {
    // Nothing is saved on the way, so a busy moment is worth one more try.
    return Response.json(await ask().catch((e) => (status(e) >= 500 ? new Promise((r) => setTimeout(r, 1500)).then(ask) : Promise.reject(e))));
  } catch (e) {
    const s = status(e);
    if (!s) throw e;
    console.warn("[moncafe] edit with chat:", e instanceof Error ? e.message : e);
    return Response.json({ error: s === 429 ? "The AI has reached its usage limit. Wait a minute and try again." : "The AI is busy right now. Try again in a minute." }, { status: 503 });
  }
});

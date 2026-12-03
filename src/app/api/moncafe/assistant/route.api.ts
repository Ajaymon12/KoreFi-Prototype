import { handler } from "@/lib/moncafe/server/http";
import { answer, hear, type Turn } from "@/lib/moncafe/server/assistant";

export const dynamic = "force-dynamic";

/**
 * The mobile voice assistant. Two ways in:
 *  - JSON { text, history }: the phone already turned speech into text (Web Speech API).
 *  - multipart form { audio, history }: a recording, transcribed here by Gemini (browsers without speech recognition).
 * Returns { heard, answer }.
 */
export const POST = handler(async (req: Request) => {
  let heard = "";
  let history: Turn[] = [];
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData();
    const audio = form.get("audio");
    history = parseHistory(form.get("history"));
    if (!(audio instanceof Blob) || !audio.size) return Response.json({ error: "No audio was sent." }, { status: 400 });
    const mime = (audio.type || "audio/webm").split(";")[0];
    heard = await hear(Buffer.from(await audio.arrayBuffer()), mime);
  } else {
    const body = (await req.json().catch(() => ({}))) as { text?: string; history?: unknown };
    heard = (body.text ?? "").trim();
    history = parseHistory(body.history);
  }
  if (!heard) return Response.json({ heard: "", answer: "" });
  return Response.json({ heard, answer: await answer(heard, history) });
});

function parseHistory(raw: unknown): Turn[] {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v
    .filter((t): t is Turn => !!t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .slice(-6)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 600) }));
}

import { timingSafeEqual } from "node:crypto";
import { DEMO_ORG, withOrg } from "@/lib/moncafe/server/org";
import { fail } from "@/lib/moncafe/server/http";
import { aiConfigured } from "@/lib/moncafe/server/ai";
import { answer, hear, type Turn } from "@/lib/moncafe/server/assistant";

export const dynamic = "force-dynamic";

/**
 * The mobile voice assistant. Two ways in:
 *  - JSON { text, history }: the phone already turned speech into text (Web Speech API).
 *  - multipart form { audio, history }: a recording, transcribed here by Gemini (browsers without speech recognition).
 * Returns { heard, answer }.
 *
 * Unlike the rest of /api/moncafe it can run on Vercel: it needs no Supabase, only the AI key, and it reads
 * generated demo data. Off this machine it asks for MOBILE_PASSCODE (header x-korefi-passcode), so a public
 * link can't spend the AI quota.
 */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  try {
    // The phone app is the demo's: its passcode says nothing about who is asking.
    return await withOrg(DEMO_ORG, () => respond(req));
  } catch (e) {
    return fail(e);
  }
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function guard(req: Request): Response | null {
  if (!aiConfigured()) return Response.json({ error: "The assistant needs AI_API_KEY (and AI_BASE_URL, AI_MODEL) on the server." }, { status: 503 });
  if (LOCAL.test(req.headers.get("host") ?? "")) return null;
  const expected = process.env.MOBILE_PASSCODE ?? "";
  if (!expected) return Response.json({ error: "The voice assistant isn't switched on for this site (MOBILE_PASSCODE isn't set)." }, { status: 403 });
  const given = Buffer.from(req.headers.get("x-korefi-passcode") ?? "");
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return Response.json({ error: "Enter the passcode to use KoreFi voice.", passcode: true }, { status: 401 });
  return null;
}

async function respond(req: Request) {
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
}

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

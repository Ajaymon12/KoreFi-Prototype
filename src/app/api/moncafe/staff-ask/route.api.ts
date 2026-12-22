import { askWithFile } from "@/lib/moncafe/server/ai";
import { chatModelId, hearingId } from "@/lib/moncafe/models";
import { hearWith } from "@/lib/moncafe/server/hearing";
import { dbConfigured } from "@/lib/moncafe/server/db";
import { fail, handler } from "@/lib/moncafe/server/http";
import { getKnowledge, STARTER } from "@/lib/moncafe/server/knowledge";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { answerStaff } from "@/lib/moncafe/server/staffGuide";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_FILE = 4_000_000;
const COUNT = `This photo is of a milk delivery at a cafe. Count the containers you can clearly see: "milk" is gallon jugs of dairy milk, "oat" is cartons of oat milk (plain cartons count as oat milk).
Reply with only JSON: {"milk": number, "oat": number}. If the photo doesn't show a delivery like that, or is too unclear to count, reply with only: null`;

/**
 * What the staff phone app can't work out itself. A form with one of: `text`, a question for the staff guide, and the `chatModel` to answer it → { answer };
 * `audio`, a voice note, and the `model` to hear it with → { heard }; `photo`, of the practice milk delivery → { seen }. Reads only: nothing is saved or sent.
 * With no database (a developer's copy) it answers from the built-in guide, as the practice stock count does.
 */
export async function POST(req: Request) {
  if (dbConfigured()) return saved(req);
  try {
    return await reply(req, async () => STARTER);
  } catch (e) {
    return fail(e);
  }
}
const saved = handler((req) => reply(req, getKnowledge), "staff");

async function reply(req: Request, guide: typeof getKnowledge): Promise<Response> {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  const form = await req.formData();
  const audio = form.get("audio");
  const photo = form.get("photo");
  const type = (f: Blob, other: string) => (f.type || other).split(";")[0];
  for (const f of [audio, photo]) if (f instanceof Blob && f.size > MAX_FILE) return Response.json({ error: "That was too big. Try a shorter one." }, { status: 413 });
  if (audio instanceof Blob) return Response.json({ heard: await hearWith(fromOurPage(req) ? hearingId(form.get("model")) : "free", Buffer.from(await audio.arrayBuffer()), type(audio, "audio/webm")) });
  if (photo instanceof Blob) {
    const said = await askWithFile({ prompt: COUNT, bytes: Buffer.from(await photo.arrayBuffer()), mimeType: type(photo, "image/jpeg") });
    return Response.json({ seen: seen(said) });
  }
  const text = String(form.get("text") ?? "").trim().slice(0, 500);
  if (!text) return Response.json({ error: "Ask a question first." }, { status: 400 });
  return Response.json({ answer: await answerStaff(text, await guide(), fromOurPage(req) ? chatModelId(form.get("chatModel")) : "free") });
}

/** The two numbers, or null when it couldn't tell. */
function seen(said: string): { milk: number; oat: number } | null {
  try {
    const { milk, oat } = JSON.parse(/\{[^}]*\}/.exec(said)?.[0] ?? "null") as { milk: unknown; oat: unknown };
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 100;
    return ok(milk) && ok(oat) && milk + oat > 0 ? { milk, oat } : null;
  } catch {
    return null;
  }
}

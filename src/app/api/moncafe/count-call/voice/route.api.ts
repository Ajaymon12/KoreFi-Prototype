import { liveHearing, readAloud } from "@/lib/moncafe/server/ai";
import { hearWords, langId } from "@/lib/moncafe/languages";
import { fail } from "@/lib/moncafe/server/http";
import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { claudeKey, openaiKey } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { signed } from "@/lib/moncafe/server/seal";

export const dynamic = "force-dynamic";

/** Which paid models can be chosen: whether there's a key, never the key. */
export async function GET(req: Request) {
  const blocked = await practiceGuard(req);
  return blocked ?? Response.json({ openai: !!openaiKey(), claude: !!claudeKey() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * The stock count's live voice: Google hears, Deepgram speaks. JSON { hear: true } → where and how the phone streams its microphone.
 * { say, sig } → that line read aloud (24 kHz, 16-bit mono), only if KoreFi wrote it (`sig` from count-call).
 */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const body = (await req.json().catch(() => ({}))) as { hear?: boolean; lang?: string; say?: string; sig?: string };
    if (body.hear) {
      return Response.json(await liveHearing([...COUNT_ITEMS.map((i) => i.name.toLowerCase()), "cases", "bags", "units", "grams", "pounds", "ounces", "bundles", "half", "quarter", ...hearWords(langId(body.lang))]), { headers: { "Cache-Control": "no-store" } });
    }
    if (!body.say || !signed("line", body.say, body.sig ?? "")) return Response.json({ error: "KoreFi only reads its own lines aloud." }, { status: 400 });
    return new Response(await readAloud(body.say, req.signal), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (e) {
    // The phone carries on without it (its own voice, or recording), so only this says why.
    console.warn("[count-call voice]", e instanceof Error ? e.message : e);
    return fail(e);
  }
}

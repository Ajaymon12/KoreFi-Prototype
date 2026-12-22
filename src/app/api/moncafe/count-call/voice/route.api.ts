import { stockItemsOf } from "@/lib/moncafe/inventory";
import { liveHearing, readAloud } from "@/lib/moncafe/server/ai";
import { fail } from "@/lib/moncafe/server/http";
import { STARTER } from "@/lib/moncafe/server/knowledge";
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
    const body = (await req.json().catch(() => ({}))) as { hear?: boolean; say?: string; sig?: string };
    if (body.hear) {
      const items = stockItemsOf(STARTER);
      return Response.json(await liveHearing([...items.map((i) => i.name.toLowerCase()), "cases", "gallons", "cartons", "bags", "tins", "units", "bundles", "half", "quarter"]), { headers: { "Cache-Control": "no-store" } });
    }
    if (!body.say || !signed("line", body.say, body.sig ?? "")) return Response.json({ error: "KoreFi only reads its own lines aloud." }, { status: 400 });
    return new Response(await readAloud(body.say, req.signal), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (e) {
    // The phone carries on without it (its own voice, or recording), so only this says why.
    console.warn("[count-call voice]", e instanceof Error ? e.message : e);
    return fail(e);
  }
}

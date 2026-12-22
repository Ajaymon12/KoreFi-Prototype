import { stockItemsOf } from "@/lib/moncafe/inventory";
import { STARTER } from "@/lib/moncafe/server/knowledge";
import { startLiveCall } from "@/lib/moncafe/server/liveCall";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";

export const dynamic = "force-dynamic";

/** Starts a call on the paid live voice. JSON { sdp } → { sdp }, or 503 when the phone should use the free voice. */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  if (!fromOurPage(req)) return Response.json({ error: "Open KoreFi to start a call." }, { status: 403 });
  const { sdp } = ((await req.json().catch(() => null)) ?? {}) as { sdp?: unknown };
  const answer = typeof sdp === "string" ? await startLiveCall(sdp, stockItemsOf(STARTER).map((i) => i.name.toLowerCase())) : null;
  return Response.json(answer ? { sdp: answer } : { error: "The live voice isn't available." }, { status: answer ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}

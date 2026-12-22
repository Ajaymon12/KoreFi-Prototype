import { stockItemsOf } from "@/lib/moncafe/inventory";
import { STARTER } from "@/lib/moncafe/server/knowledge";
import { liveCallEnded, startLiveCall } from "@/lib/moncafe/server/liveCall";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";

export const dynamic = "force-dynamic";

/** Starts a call on the paid live voice. JSON { sdp } → { sdp }, or 503 when the phone should use the free voice.
 *  { ended } is how many seconds a call lasted, for the API monitor's cost. */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  if (!fromOurPage(req)) return Response.json({ error: "Open KoreFi to start a call." }, { status: 403 });
  const { sdp, ended } = ((await req.json().catch(() => null)) ?? {}) as { sdp?: unknown; ended?: unknown };
  if (typeof ended === "number") {
    liveCallEnded(ended);
    return new Response(null, { status: 204 });
  }
  const answer = typeof sdp === "string" ? await startLiveCall(sdp, stockItemsOf(STARTER).map((i) => i.name.toLowerCase())) : null;
  return Response.json(answer ? { sdp: answer } : { error: "The live voice isn't available." }, { status: answer ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}

import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { startLiveCall } from "@/lib/moncafe/server/liveCall";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";

export const dynamic = "force-dynamic";

/** Starts a call on the paid live voice. JSON { sdp, outlet } → { sdp }, or 503 when the phone should use the free voice. */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  if (!fromOurPage(req)) return Response.json({ error: "Open KoreFi to start a call." }, { status: 403 });
  const { sdp, outlet } = ((await req.json().catch(() => null)) ?? {}) as { sdp?: unknown; outlet?: unknown };
  // It goes into the instructions: a name, and nothing that could read as more.
  const place = typeof outlet === "string" ? outlet.replace(/[^\p{L}\p{N} &'’-]/gu, "").trim().slice(0, 40) : "";
  const answer = typeof sdp === "string" ? await startLiveCall(sdp, COUNT_ITEMS, place) : null;
  return Response.json(answer ? { sdp: answer } : { error: "The live voice isn't available." }, { status: answer ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}

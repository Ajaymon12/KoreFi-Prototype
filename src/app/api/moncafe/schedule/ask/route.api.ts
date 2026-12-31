import type { Turn } from "@/lib/moncafe/server/assistant";
import { handler } from "@/lib/moncafe/server/http";
import { pickedModel } from "@/lib/moncafe/server/chatModels";
import { askSchedule, type ScheduleFilter } from "@/lib/moncafe/server/scheduleChat";

export const dynamic = "force-dynamic";

/** A question or request about the schedule, from KoreFi's chat. Changes nothing: changes come back as buttons. */
export const POST = handler(async (req) => {
  const { text, history, view, model } = (await req.json().catch(() => ({}))) as { text?: string; history?: Turn[]; view?: ScheduleFilter; model?: string };
  if (!text?.trim()) return Response.json({ error: "Nothing was asked." }, { status: 400 });
  return Response.json(await askSchedule(text.trim().slice(0, 1000), Array.isArray(history) ? history : [], view, new Date(), undefined, undefined, pickedModel(model)));
}, "viewer");

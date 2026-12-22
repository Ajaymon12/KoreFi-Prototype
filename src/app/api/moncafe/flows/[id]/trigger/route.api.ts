import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import type { FlowRow } from "@/lib/moncafe/server/engine";
import type { FlowDefinition } from "@/lib/moncafe/pieces";
import { runTimeLabel, type RunTime } from "@/lib/moncafe/scheduleAsk";

export const dynamic = "force-dynamic";

const NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A schedule trigger set to `t`, keeping the steps after it. */
function retime(def: FlowDefinition, t: RunTime): FlowDefinition {
  const s = def.trigger.settings;
  const clock = runTimeLabel(t).split(", ")[1].replace(":00 ", " ");
  const displayName = t.every === "day" ? `Every day at ${clock}` : `Every ${NAMES[t.day]} at ${clock}`;
  const input = t.every === "day" ? { hour: t.hour, minute: t.minute } : { day_of_the_week: String(t.day), hour: t.hour, minute: t.minute };
  return { trigger: { ...def.trigger, displayName, settings: { ...s, pieceName: "schedule", triggerName: t.every === "day" ? "every_day" : "every_week", input } } };
}

const valid = (t: Partial<RunTime> | undefined): t is RunTime =>
  !!t && (t.every === "day" || (t.every === "week" && Number.isInteger(t.day) && t.day! >= 0 && t.day! <= 6)) && Number.isInteger(t.hour) && t.hour! >= 0 && t.hour! <= 23 && Number.isInteger(t.minute) && t.minute! >= 0 && t.minute! <= 59;

/** When a scheduled flow runs, from KoreFi's chat. Changes the draft and the published version together, so only
 *  the time moves: other unpublished edits stay unpublished. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const f = await db.one<FlowRow>("mc_flows", id);
  if (!f) return Response.json({ error: "Flow not found." }, { status: 404 });
  const t = ((await req.json().catch(() => ({}))) as { time?: Partial<RunTime> }).time;
  if (!valid(t)) return Response.json({ error: "That isn't a time the agent can run." }, { status: 400 });
  if (f.definition.trigger.settings.pieceName !== "schedule") return Response.json({ error: "This agent runs when it gets a message, not on a schedule." }, { status: 400 });
  const now = new Date().toISOString();
  // Like publishing: the new time waits for its next turn instead of running one it "missed" today.
  const state = { ...f.state, ...(f.state?.published && { published: retime(f.state.published, t) }), lastScheduledAt: Date.now() };
  const saved = await db.update<FlowRow>("mc_flows", id, { definition: retime(f.definition, t), state, updated_at: now });
  await record(req, { action: "schedule", text: `Changed when ${f.name} runs`, detail: runTimeLabel(t), flowId: id });
  return Response.json(saved);
});

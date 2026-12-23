import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { fromKoreFi, type ScheduleAction } from "@/lib/moncafe/server/invites";
import { buildNow } from "@/lib/moncafe/server/scheduleRun";
import { scheduleView } from "@/lib/moncafe/server/weeks";

export const dynamic = "force-dynamic";
/** Building a week runs the whole agent. */
export const maxDuration = 60;

/** A week's schedule (?week=its Monday; the newest without), with who has confirmed, can't work or is covering. */
export const GET = handler(async (req) => Response.json(await scheduleView(new URL(req.url).searchParams.get("week"))));

/** Builds next week, invites staff, marks someone as can't work, or asks someone to take a shift. Sends Telegram messages. */
export const POST = handler(async (req) => {
  const a = (await req.json().catch(() => null)) as ScheduleAction | null;
  if (!a?.week || !(a.do === "build" || a.do === "invite" || ((a.do === "out" || (a.do === "take" && a.name)) && a.shift))) return Response.json({ error: "That isn't something the schedule can do." }, { status: 400 });
  const text = a.do === "build" ? await buildNow(a.week) : await fromKoreFi(a);
  await record(req, { action: "schedule", text: a.do === "build" ? "Built next week's schedule" : a.do === "invite" ? "Invited staff to the schedule" : a.do === "out" ? "Marked someone as unable to work" : "Asked someone to take a shift", detail: text });
  return Response.json({ text });
});

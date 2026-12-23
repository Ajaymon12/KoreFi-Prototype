import { handler } from "@/lib/moncafe/server/http";
import { canMessage, fromPhone, playedBy, readStore } from "@/lib/moncafe/server/invites";
import { getKnowledge } from "@/lib/moncafe/server/knowledge";
import { actionFrom, managerView } from "@/lib/moncafe/server/managerShifts";
import { record, whoIs } from "@/lib/moncafe/server/people";
import { buildNow } from "@/lib/moncafe/server/scheduleRun";
import type { ManagerShiftAction } from "@/lib/moncafe/managerShifts";

export const dynamic = "force-dynamic";
/** Building a week runs the whole agent. */
export const maxDuration = 60;

const look = async (outlets: string[]) => {
  const [store, knowledge, bots, canSend] = await Promise.all([readStore(), getKnowledge(), playedBy(), canMessage()]);
  return managerView(store, outlets, { knowledge, bots, canSend, now: new Date() });
};
const LOG: Record<ManagerShiftAction["do"], string> = { build: "Built next week’s schedule", invite: "Invited staff to the schedule", out: "Marked someone as unable to work", take: "Asked someone to take a shift", mine: "Is finding cover themselves", covered: "Got cover by phone", next: "Asked for other cover", answer: "Answered a staff request" };

/** The Schedule agent's schedule at this manager's outlets: this week and later. */
export const GET = handler(async (req) => Response.json(await look((await whoIs(req))!.outlets)), "editor");

/** Something they tapped. Messages staff on Telegram, except building a week, which only tells managers. Returns what happened, and the schedule after it. */
export const POST = handler(async (req) => {
  const a = actionFrom(await req.json().catch(() => null));
  if (!a) return Response.json({ error: "That isn’t something the schedule can do." }, { status: 400 });
  if (a.do !== "build" && !(await canMessage())) return Response.json({ error: "KoreFi can’t message staff yet. Connect Telegram in the full workspace first." }, { status: 409 });
  const { outlets } = (await whoIs(req))!;
  const text = a.do === "build" ? await buildNow(a.week, outlets) : await fromPhone(a, outlets);
  await record(req, { action: "schedule", text: LOG[a.do], detail: text });
  return Response.json({ text, view: await look(outlets) });
}, "editor");

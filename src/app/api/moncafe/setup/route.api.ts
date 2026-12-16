import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { answerSetup, getSetup } from "@/lib/moncafe/server/setup";
import { NOTES } from "@/lib/moncafe/knowledge";
import { SETUP_NOTES, type SetupAnswer } from "@/lib/moncafe/setup";

export const dynamic = "force-dynamic";

/** Where a new restaurant's setup is (/welcome). */
export const GET = handler(async () => Response.json(await getSetup()));

/** Answers one step: { step, … } (lib/moncafe/setup). Returns where setup is now. */
export const POST = handler(async (req: Request) => {
  const answer = ((await req.json().catch(() => null)) ?? {}) as SetupAnswer;
  const now = await answerSetup(answer);
  if (answer.step === "restaurant") await record(req, { action: "restaurant", text: "Set the restaurant's name, outlets and time zone", detail: `${now.name}, ${now.outlets.length} ${now.outlets.length === 1 ? "outlet" : "outlets"}` });
  if (answer.step === "hours") await record(req, { action: "restaurant", text: "Set the outlets' hours and managers" });
  if (answer.step === "knowledge") await record(req, { action: "restaurant", text: "Filled in the knowledge base", detail: SETUP_NOTES.filter((n) => now.notes[n]).map((n) => NOTES[n]).join(", ") || "Left empty" });
  if (answer.step === "review") await record(req, { action: "restaurant", text: "Finished setup" });
  return Response.json(now);
});

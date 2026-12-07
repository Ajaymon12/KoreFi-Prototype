import { handler } from "@/lib/moncafe/server/http";
import { scheduleInsights } from "@/lib/moncafe/server/insights";

export const dynamic = "force-dynamic";

/** What stands out in a week's schedule (?week=its Monday), most useful first. Changes nothing. */
export const GET = handler(async (req) => Response.json(await scheduleInsights(new URL(req.url).searchParams.get("week") ?? "")));

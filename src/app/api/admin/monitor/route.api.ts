import { RANGES } from "@/lib/admin/apiMonitor";
import { readMonitor } from "@/lib/moncafe/server/apiMonitor";
import { teamHandler } from "@/lib/moncafe/server/http";

export const dynamic = "force-dynamic";

/** The outside services KoreFi calls: ?hours=24 or 168. */
export const GET = teamHandler(async (req) => {
  const asked = Number(new URL(req.url).searchParams.get("hours"));
  return Response.json(await readMonitor(RANGES.find((r) => r.hours === asked)?.hours ?? RANGES[0].hours));
});

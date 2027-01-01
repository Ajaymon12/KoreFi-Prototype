import { handler } from "@/lib/moncafe/server/http";
import { isDemoOrg, NoDataError } from "@/lib/moncafe/server/org";
import { messaging } from "@/lib/moncafe/server/setup";
import { connectLink, readStarts } from "@/lib/moncafe/server/sharedBot";

export const dynamic = "force-dynamic";

/** Whether they've pressed Start yet. Reads KoreFi's bot first, so asking is what connects them. */
export const GET = handler(async () => {
  // Two readers at once make Telegram refuse one of them; the next ask, a moment later, gets it.
  await readStarts().catch((e) => console.warn("[setup] bot not read:", e instanceof Error ? e.message : e));
  return Response.json(await messaging());
});

/** A one-time link to KoreFi's own bot. */
export const POST = handler(async () => {
  if (isDemoOrg()) throw new NoDataError("Mon' Cafe has its own bot.");
  return Response.json({ url: await connectLink() });
}, "admin");

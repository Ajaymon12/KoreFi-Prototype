import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { keepFoodPct, storePayouts } from "@/lib/moncafe/server/storePayouts";

export const dynamic = "force-dynamic";

/** What each delivery app paid each store, by day (null: no reports yet). Company-wide money, so not for staff. */
export const GET = handler(async () => Response.json(await storePayouts()));

/** Food as a % of menu price: { foodPct }. */
export const PATCH = handler(async (req: Request) => {
  const { foodPct } = (await req.json().catch(() => ({}))) as { foodPct?: unknown };
  const pct = await keepFoodPct(foodPct);
  await record(req, { action: "restaurant", text: "Changed the food cost used for offers", detail: `${pct}% of menu price` });
  return Response.json({ foodPct: pct });
});

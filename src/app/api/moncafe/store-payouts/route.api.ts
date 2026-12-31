import { handler } from "@/lib/moncafe/server/http";
import { storePayouts } from "@/lib/moncafe/server/storePayouts";

export const dynamic = "force-dynamic";

/** What each delivery app paid each store, by day (null: no reports yet). Company-wide money, so not for staff. */
export const GET = handler(async () => Response.json(await storePayouts()));

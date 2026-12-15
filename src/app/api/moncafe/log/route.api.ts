import { handler } from "@/lib/moncafe/server/http";
import { readLog } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Who changed what, newest first. */
export const GET = handler(async () => Response.json(await readLog()));

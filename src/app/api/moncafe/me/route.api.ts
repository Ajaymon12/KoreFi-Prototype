import { handler } from "@/lib/moncafe/server/http";
import { whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Who is signed in, and what they can do. */
export const GET = handler(async (req: Request) => Response.json(await whoIs(req)), "staff");

import { handler } from "@/lib/moncafe/server/http";
import { openInvites } from "@/lib/moncafe/server/links";

export const dynamic = "force-dynamic";

/** Who has been invited and hasn't accepted. */
export const GET = handler(async () => Response.json(await openInvites()));

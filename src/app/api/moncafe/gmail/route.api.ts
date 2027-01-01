import { disconnect, gmailView } from "@/lib/moncafe/server/gmail";
import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Which Gmail KoreFi sends from, and how the last email went. */
export const GET = handler(async (req: Request) => Response.json(await gmailView(req)));

export const DELETE = handler(async (req: Request) => {
  const email = await disconnect();
  if (email) await record(req, { action: "integration", text: `Disconnected Gmail ${email}` });
  return new Response(null, { status: 204 });
}, "admin");

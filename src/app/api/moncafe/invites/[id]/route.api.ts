import { handler, type Params } from "@/lib/moncafe/server/http";
import { cancelInvite, resend } from "@/lib/moncafe/server/links";
import { record, whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

const gone = () => Response.json({ error: "That invite was already accepted or cancelled." }, { status: 404 });

/** Sends it again with a new link. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const sent = await resend(req, (await params).id, (await whoIs(req))?.name);
  if (!sent) return gone();
  await record(req, { action: "people", text: "Sent an invite again", detail: sent.email });
  return Response.json(sent);
}, "admin");

export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const email = await cancelInvite((await params).id);
  if (!email) return gone();
  await record(req, { action: "people", text: "Cancelled an invite", detail: email });
  return new Response(null, { status: 204 });
}, "admin");

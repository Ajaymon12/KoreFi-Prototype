import { handler, type Params } from "@/lib/moncafe/server/http";
import { cancelInvite, openInvite, resend } from "@/lib/moncafe/server/links";
import { record, whoIs } from "@/lib/moncafe/server/people";
import { mayChange, savedAccess } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

const gone = () => Response.json({ error: "That invite was already accepted or cancelled." }, { status: 404 });

/** Only an owner may touch an owner's invite. */
async function blocked(req: Request, id: string): Promise<Response | null> {
  const r = await openInvite(id);
  if (!r) return gone();
  const role = savedAccess(r.meta)?.role;
  return role && !mayChange((await whoIs(req))!, role) ? Response.json({ error: "Only an owner can change an owner's invite." }, { status: 403 }) : null;
}

/** Sends it again with a new link. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const no = await blocked(req, (await params).id);
  if (no) return no;
  const sent = await resend(req, (await params).id, (await whoIs(req))?.name);
  if (!sent) return gone();
  await record(req, { action: "people", text: "Sent an invite again", detail: sent.email });
  return Response.json(sent);
}, "admin");

export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const no = await blocked(req, (await params).id);
  if (no) return no;
  const email = await cancelInvite((await params).id);
  if (!email) return gone();
  await record(req, { action: "people", text: "Cancelled an invite", detail: email });
  return new Response(null, { status: 204 });
}, "admin");

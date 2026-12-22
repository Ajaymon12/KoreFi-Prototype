import { handler } from "@/lib/moncafe/server/http";
import { cleanEmail, invite, openInvites, wantedAccess } from "@/lib/moncafe/server/links";
import { listPeople, record, whoIs } from "@/lib/moncafe/server/people";
import { accessText, mayChange } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

export const GET = handler(async () => Response.json(await listPeople()));

/** Invites someone: { name, email, role, admin, outlets } → their one-time link, and whether it was emailed. */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; role?: unknown; admin?: unknown; outlets?: unknown };
  const me = (await whoIs(req))!;
  const access = await wantedAccess(me, body);
  // A second invite replaces the first, so this would be a way to undo an owner's.
  if ((await openInvites()).some((i) => i.email === cleanEmail(body.email) && !mayChange(me, i.role))) return Response.json({ error: "They're already invited as an owner, and only an owner can change that." }, { status: 403 });
  const sent = await invite(req, { name: body.name, email: body.email, access, by: me.name });
  await record(req, { action: "people", text: `Invited ${String(body.name).trim()}`, detail: `${sent.email}, ${accessText(access)}` });
  return Response.json(sent);
}, "admin");

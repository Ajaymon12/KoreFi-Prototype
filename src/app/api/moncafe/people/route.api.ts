import { handler } from "@/lib/moncafe/server/http";
import { invite } from "@/lib/moncafe/server/links";
import { listPeople, record, whoIs } from "@/lib/moncafe/server/people";
import { ACCESS_ROLES, isAccessRole } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

export const GET = handler(async () => Response.json(await listPeople()));

/** Invites someone: { name, email, role } → their one-time link, and whether it was emailed. */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; role?: unknown };
  if (!isAccessRole(body.role)) return Response.json({ error: "Pick a role." }, { status: 400 });
  const sent = await invite(req, { name: body.name, email: body.email, role: body.role, by: (await whoIs(req))?.name });
  await record(req, { action: "people", text: `Invited ${String(body.name).trim()}`, detail: `${sent.email}, ${ACCESS_ROLES[body.role].label}` });
  return Response.json(sent);
}, "admin");

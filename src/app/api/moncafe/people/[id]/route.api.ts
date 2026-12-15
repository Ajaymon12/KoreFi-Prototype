import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { resetFor } from "@/lib/moncafe/server/links";
import { hashPassword, newPassword } from "@/lib/moncafe/server/passwords";
import { forgetPeople, orgPeople, record, whoIs } from "@/lib/moncafe/server/people";
import { ACCESS_ROLES, isAccessRole } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

/** The person, unless it's nobody or the one asking: nobody can lock themselves out or change their own role. */
async function find(req: Request, id: string) {
  const person = (await orgPeople()).find((p) => p.id === id);
  if (!person) return { error: Response.json({ error: "That person no longer has access." }, { status: 404 }) };
  if ((await whoIs(req))?.email === person.name) return { error: Response.json({ error: "Ask another admin to change your own access." }, { status: 400 }) };
  return { person };
}

/** { role } changes what they can do; { reset: true } signs them out everywhere and gives a link to choose a new one. */
export const PATCH = handler(async (req: Request, { params }: Params<"id">) => {
  const { person, error } = await find(req, (await params).id);
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { role?: unknown; reset?: unknown };
  if (body.reset === true) {
    // The link first: if it can't be made, the old password still works.
    const sent = await resetFor(req, person);
    // Sessions are dated to the second, so the cut-off is too: a new one works straight away.
    // The old password goes now, for one nobody knows.
    await db.update("mc_connections", person.id, { secret: await hashPassword(newPassword()), meta: { ...person.meta, sessionsFrom: Math.floor(Date.now() / 1000) * 1000 } });
    forgetPeople();
    await record(req, { action: "people", text: `Reset ${person.meta.name}'s password` });
    return Response.json(sent);
  }
  if (!isAccessRole(body.role)) return Response.json({ error: "Pick a role." }, { status: 400 });
  if (body.role !== person.meta.role) {
    await db.update("mc_connections", person.id, { meta: { ...person.meta, role: body.role } });
    forgetPeople();
    await record(req, { action: "people", text: `Made ${person.meta.name} ${body.role === "viewer" ? "a" : "an"} ${ACCESS_ROLES[body.role].label.toLowerCase()}` });
  }
  return Response.json({ ok: true });
}, "admin");

export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const { person, error } = await find(req, (await params).id);
  if (error) return error;
  await db.remove("mc_connections", person.id);
  forgetPeople();
  await record(req, { action: "people", text: `Removed ${person.meta.name}'s access` });
  return new Response(null, { status: 204 });
}, "admin");

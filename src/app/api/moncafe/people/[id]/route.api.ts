import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { resetPerson, wantedAccess } from "@/lib/moncafe/server/links";
import { forgetPeople, orgPeople, record, whoIs } from "@/lib/moncafe/server/people";
import { accessText, mayChange, savedAccess } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

/** The person, unless it's nobody, the one asking (nobody can lock themselves out or change their own role), or an owner
 *  when it isn't an owner asking. */
async function find(req: Request, id: string) {
  const person = (await orgPeople()).find((p) => p.id === id);
  if (!person) return { error: Response.json({ error: "That person no longer has access." }, { status: 404 }) };
  const me = (await whoIs(req))!;
  if (me.email === person.name) return { error: Response.json({ error: "Ask another admin to change your own access." }, { status: 400 }) };
  const now = savedAccess(person.meta);
  if (now && !mayChange(me, now.role)) return { error: Response.json({ error: "Only an owner can change an owner's access." }, { status: 403 }) };
  return { person, me, now };
}

/** { role, admin, outlets } changes what they can do; { reset: true } signs them out everywhere and gives a link to choose a new one. */
export const PATCH = handler(async (req: Request, { params }: Params<"id">) => {
  const { person, me, now, error } = await find(req, (await params).id);
  if (error) return error;
  const body = (await req.json().catch(() => ({}))) as { role?: unknown; admin?: unknown; outlets?: unknown; reset?: unknown };
  if (body.reset === true) {
    const sent = await resetPerson(req, person);
    await record(req, { action: "people", text: `Reset ${person.meta.name}'s password` });
    return Response.json(sent);
  }
  const access = await wantedAccess(me, body);
  if (!now || accessText(access) !== accessText(now) || access.outlets.join() !== now.outlets.join()) {
    await db.update("mc_connections", person.id, { meta: { ...person.meta, ...access } });
    forgetPeople();
    await record(req, { action: "people", text: `Changed ${person.meta.name}'s access`, detail: accessText(access) });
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

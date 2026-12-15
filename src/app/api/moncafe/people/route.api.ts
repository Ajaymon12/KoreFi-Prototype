import { gateUsers } from "@/lib/gate";
import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import { hashPassword, newPassword } from "@/lib/moncafe/server/passwords";
import { forgetPeople, listPeople, PERSON_PIECE, personRow, record, whoIs } from "@/lib/moncafe/server/people";
import { ACCESS_ROLES, isAccessRole } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

export const GET = handler(async () => Response.json(await listPeople()));

/** Adds someone: { name, email, role } → their password, shown this once (only its hash is kept). */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; role?: unknown };
  const name = String(body.name ?? "").trim().slice(0, 80);
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!name) return Response.json({ error: "Add their name." }, { status: 400 });
  // No "|": it separates the parts of the session cookie (lib/gate).
  if (!/^[^\s@|,;]+@[^\s@|,;]+\.[^\s@|,;]+$/.test(email) || email.length > 200) return Response.json({ error: "That email doesn't look right." }, { status: 400 });
  if (!isAccessRole(body.role)) return Response.json({ error: "Pick a role." }, { status: 400 });
  if ((await listPeople()).some((p) => p.email === email)) return Response.json({ error: "Someone with that email already has access." }, { status: 400 });
  // One email, one org: it's how signing in knows where they belong. Two rows would make that a guess.
  if (gateUsers().has(email) || (await personRow(email, true))) return Response.json({ error: "That email already has a KoreFi login. Use another one." }, { status: 400 });
  const password = newPassword();
  const me = await whoIs(req);
  await db.insert("mc_connections", { piece: PERSON_PIECE, name: email, secret: await hashPassword(password), meta: { name, role: body.role, addedBy: me?.name } });
  forgetPeople();
  await record(req, { action: "people", text: `Gave ${name} access`, detail: `${email}, ${ACCESS_ROLES[body.role].label}` });
  return Response.json({ email, password });
}, "admin");

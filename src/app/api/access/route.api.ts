import { GATE_COOKIE, GATE_MAX_AGE, gateUsers, makeSession, same } from "@/lib/gate";
import { checkPassword } from "@/lib/moncafe/server/passwords";
import { withOrg } from "@/lib/moncafe/server/org";
import { personOf, personRow, record } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

const cookie = (value: string, maxAge: number) =>
  `${GATE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

/** Sign in: { email, password } → session cookie. */
export async function POST(req: Request) {
  if (!process.env.GATE_SECRET) return Response.json({ error: "GATE_SECRET isn't set on the server." }, { status: 500 });
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
  const email = String(body.email ?? "").trim().toLowerCase();
  const expected = gateUsers().get(email);
  // Compare even for unknown emails so timing doesn't reveal which addresses exist.
  let ok = same(String(body.password ?? ""), expected ?? "\0") && expected !== undefined;
  // Someone added in Settings. DEMO_USERS wins when an email is in both.
  if (expected === undefined) {
    const person = await personRow(email, true).catch(() => null);
    ok = await checkPassword(String(body.password ?? "").trim(), person?.secret ?? `${"0".repeat(32)}:${"0".repeat(64)}`);
  }
  if (!ok) return Response.json({ error: "That email or password isn't right." }, { status: 401 });
  const session = await makeSession(email);
  const me = await personOf(session).catch(() => null);
  if (me) await withOrg(me.org, () => record(req, { action: "signin", text: "Signed in" }, me));
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "content-type": "application/json", "set-cookie": cookie(session, GATE_MAX_AGE) },
  });
}

/** Sign out. */
export async function DELETE() {
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": cookie("", 0) } });
}

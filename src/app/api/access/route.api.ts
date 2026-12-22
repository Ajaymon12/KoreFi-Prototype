import { gateUsers, makeSession, same } from "@/lib/gate";
import { sessionCookie } from "@/lib/moncafe/server/session";
import { checkPassword } from "@/lib/moncafe/server/passwords";
import { withOrg } from "@/lib/moncafe/server/org";
import { personOf, personRow, record } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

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
  const me = await personOf(session).catch((e) => (console.error("[gate]", e), undefined));
  if (me === undefined) return Response.json({ error: "Couldn't sign you in. Try again in a minute." }, { status: 503 });
  // Right password, but their restaurant is switched off.
  if (!me) return Response.json({ error: "KoreFi is switched off for your restaurant. Contact KoreFi to turn it back on." }, { status: 403 });
  await withOrg(me.org, () => record(req, { action: "signin", text: "Signed in" }, me));
  return new Response(JSON.stringify({ ok: true, team: me.team }), {
    headers: { "content-type": "application/json", "set-cookie": sessionCookie(session) },
  });
}

/** Sign out. */
export async function DELETE() {
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": sessionCookie("") } });
}

import { GATE_COOKIE, GATE_MAX_AGE, gateUsers, makeSession, same } from "@/lib/gate";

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
  const ok = same(String(body.password ?? ""), expected ?? "\0") && expected !== undefined;
  if (!ok) return Response.json({ error: "That email or password isn't right." }, { status: 401 });
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "content-type": "application/json", "set-cookie": cookie(await makeSession(email), GATE_MAX_AGE) },
  });
}

/** Sign out. */
export async function DELETE() {
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": cookie("", 0) } });
}

import { makeSession } from "@/lib/gate";
import { fail, guard } from "@/lib/moncafe/server/http";
import { look, redeem } from "@/lib/moncafe/server/links";
import { DEMO_ORG } from "@/lib/moncafe/server/org";
import { personOf } from "@/lib/moncafe/server/people";
import { signedIn } from "@/lib/moncafe/server/session";

export const dynamic = "force-dynamic";

const bad = () => Response.json({ error: "This link has expired or was already used. Ask for a new one." }, { status: 410 });

/** The /invite page. { token } says what the link is for; { token, password, name } uses it and signs them in. No sign-in needed: the link is the proof. */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  try {
    const body = (await req.json().catch(() => ({}))) as { token?: unknown; password?: unknown; name?: unknown };
    if (body.password === undefined) {
      const link = await look(body.token);
      return link ? Response.json(link) : bad();
    }
    const email = await redeem(req, body.token, { password: body.password, name: body.name });
    if (!email) return bad();
    const session = await makeSession(email);
    const me = await personOf(session);
    return Response.json({ ok: true }, { headers: signedIn(session, me?.org ?? DEMO_ORG) });
  } catch (e) {
    return fail(e);
  }
}

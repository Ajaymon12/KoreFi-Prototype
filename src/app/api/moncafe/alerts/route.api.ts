import type { Me } from "@/lib/moncafe/people";
import { dbConfigured } from "@/lib/moncafe/server/db";
import { fail } from "@/lib/moncafe/server/http";
import { withOrg } from "@/lib/moncafe/server/org";
import { whoIs } from "@/lib/moncafe/server/people";
import { addPhone, forgetPhone, sendTest } from "@/lib/moncafe/server/phones";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { phoneFrom, pushKey } from "@/lib/moncafe/server/push";
import { siteOf } from "@/lib/moncafe/server/site";

export const dynamic = "force-dynamic";

const route = (fn: (req: Request, me: Me) => Promise<Response>) => async (req: Request) => {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const me = (await whoIs(req))!;
    if (!me.gate || !dbConfigured()) return Response.json({ error: "Alerts need a signed-in manager. Try it on the hosted site." }, { status: 409 });
    return await withOrg(me.org, () => fn(req, me));
  } catch (e) {
    return fail(e);
  }
};
const manager = (me: Me) => (me.role === "manager" ? null : Response.json({ error: "Only managers get these alerts." }, { status: 403 }));

/** What the phone needs to sign up. */
export const GET = route(async (_, me) => manager(me) ?? Response.json({ key: pushKey() }));

/** This phone gets the alerts of whoever is signed in. `{ test: true }`: send one now. */
export const POST = route(async (req, me) => {
  const no = manager(me);
  if (no) return no;
  const body = (await req.json().catch(() => null)) as { test?: boolean } | null;
  if (body?.test) return Response.json({ sent: await sendTest(me.email, siteOf(req)) });
  const phone = phoneFrom(body);
  if (!phone) return Response.json({ error: "This phone can’t get alerts." }, { status: 400 });
  await addPhone(me.email, phone);
  return Response.json({ ok: true });
});

/** Not on this phone any more. Whoever holds it can say so, also after their role changed. */
export const DELETE = route(async (req) => {
  const { endpoint } = ((await req.json().catch(() => null)) ?? {}) as { endpoint?: unknown };
  if (typeof endpoint === "string") await forgetPhone(endpoint);
  return Response.json({ ok: true });
});

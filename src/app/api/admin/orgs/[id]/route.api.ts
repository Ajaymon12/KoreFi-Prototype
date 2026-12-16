import { everyOrg } from "@/lib/moncafe/server/db";
import { teamHandler, type Params } from "@/lib/moncafe/server/http";
import { invite, resend, resetPerson } from "@/lib/moncafe/server/links";
import { DEMO_ORG, withOrg, type Org } from "@/lib/moncafe/server/org";
import { setOrgActive } from "@/lib/moncafe/server/orgs";
import { orgPeople, record } from "@/lib/moncafe/server/people";
import { ACCESS_ROLES, isAccessRole } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

const orgOf = async (id: string) => (await everyOrg.select<Org>("mc_orgs", { select: "id,name", id: `eq.${id}` }))[0] ?? null;
const gone = () => Response.json({ error: "That restaurant isn't on KoreFi." }, { status: 404 });

/** { invite: id } sends that invite again; { name, email, role } invites someone (an admin without a role); { reset: id } gives that person a link
 *  to choose a new password. */
export const POST = teamHandler(async (req, me, { params }: Params<"id">) => {
  const org = await orgOf((await params).id);
  if (!org) return gone();
  const body = (await req.json().catch(() => ({}))) as { invite?: string; reset?: string; name?: unknown; email?: unknown; role?: unknown };
  return withOrg(org, async () => {
    if (body.reset) {
      const person = (await orgPeople()).find((p) => p.id === body.reset);
      if (!person) return Response.json({ error: "That person no longer has access." }, { status: 404 });
      const link = await resetPerson(req, person);
      await record(req, { action: "people", text: `Reset ${person.meta.name}'s password` }, me);
      return Response.json(link);
    }
    const role = body.role ?? "admin";
    if (!isAccessRole(role)) return Response.json({ error: "Pick a role." }, { status: 400 });
    const sent = body.invite ? await resend(req, String(body.invite)) : await invite(req, { name: body.name, email: body.email, role });
    if (!sent) return Response.json({ error: "That invite was already accepted or cancelled." }, { status: 404 });
    await record(req, { action: "people", text: body.invite ? "Sent an invite again" : `Invited ${String(body.name).trim()}`, detail: body.invite ? sent.email : `${sent.email}, ${ACCESS_ROLES[role].label}` }, me);
    return Response.json(sent);
  });
});

/** { active }: switches the restaurant off (nobody can sign in, its agents stop) or on again. */
export const PATCH = teamHandler(async (req, me, { params }: Params<"id">) => {
  const org = await orgOf((await params).id);
  if (!org) return gone();
  const { active } = (await req.json().catch(() => ({}))) as { active?: unknown };
  if (typeof active !== "boolean") return Response.json({ error: "Turn it on or off." }, { status: 400 });
  if (org.id === DEMO_ORG.id) return Response.json({ error: "The demo restaurant stays on." }, { status: 400 });
  await setOrgActive(org.id, active);
  await withOrg(org, () => record(req, { action: active ? "on" : "off", text: `Switched ${org.name} ${active ? "on" : "off"}` }, me));
  return Response.json({ ok: true });
});

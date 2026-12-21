import { everyOrg } from "@/lib/moncafe/server/db";
import { teamHandler } from "@/lib/moncafe/server/http";
import { freeEmail, invite, LinkError, openInvites } from "@/lib/moncafe/server/links";
import { DEMO_ORG, withOrg } from "@/lib/moncafe/server/org";
import { addOrg } from "@/lib/moncafe/server/orgs";
import { orgPeople, record } from "@/lib/moncafe/server/people";
import { accessFor, type OrgView } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

/** Every restaurant on KoreFi, newest first. */
export const GET = teamHandler(async () => {
  const orgs = await everyOrg.select<{ id: string; name: string; active: boolean; created_at: string }>("mc_orgs", { order: "created_at.desc" });
  const list = await Promise.all(
    orgs.map((o) =>
      withOrg(o, async (): Promise<OrgView> => {
        const [people, invites] = await Promise.all([orgPeople(), openInvites()]);
        return { id: o.id, name: o.name, active: o.active, createdAt: o.created_at, people: people.map((p) => ({ id: p.id, name: p.meta.name, email: p.name })), invites, demo: o.id === DEMO_ORG.id };
      }),
    ),
  );
  return Response.json(list);
});

/** Adds a customer: { restaurant, name, email } → a new, empty org and an invite for its first owner. */
export const POST = teamHandler(async (req, me) => {
  const body = (await req.json().catch(() => ({}))) as { restaurant?: unknown; name?: unknown; email?: unknown };
  const restaurant = String(body.restaurant ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!restaurant) throw new LinkError("Add the restaurant's name.");
  if (!String(body.name ?? "").trim()) throw new LinkError("Add their name.");
  // Checked before the org is made, so a typo doesn't leave an empty one behind.
  await freeEmail(body.email);
  const org = await addOrg(restaurant);
  return withOrg(org, async () => {
    const sent = await invite(req, { name: body.name, email: body.email, access: accessFor("owner") });
    await record(req, { action: "people", text: `Set up ${restaurant} and invited its owner`, detail: sent.email }, me);
    return Response.json(sent);
  });
});

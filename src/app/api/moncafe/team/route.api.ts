import { handler } from "@/lib/moncafe/server/http";
import { getKnowledge } from "@/lib/moncafe/server/knowledge";
import { openInvites } from "@/lib/moncafe/server/links";
import { listPeople, whoIs } from "@/lib/moncafe/server/people";
import { sharesOutlet, type TeamView } from "@/lib/moncafe/people";

export const dynamic = "force-dynamic";

/** For a manager's phone: their outlets, and the staff who work at any of them. Names only, no emails. */
export const GET = handler(async (req: Request) => {
  const me = (await whoIs(req))!;
  const [people, invites, known] = await Promise.all([listPeople(), openInvites(), me.outlets.length ? null : getKnowledge()]);
  const here = new Set(people.map((p) => p.email));
  const staff = [...people.map((p) => ({ ...p, invited: false })), ...invites.filter((i) => !here.has(i.email)).map((i) => ({ ...i, invited: true }))].filter((p) => p.role === "staff" && sharesOutlet(me, p));
  return Response.json({
    outlets: known ? known.outlets.map((o) => o.name) : me.outlets,
    staff: staff.map((p) => ({ name: p.name, outlets: p.outlets, invited: p.invited })).sort((a, b) => a.name.localeCompare(b.name)),
  } satisfies TeamView);
}, "editor");

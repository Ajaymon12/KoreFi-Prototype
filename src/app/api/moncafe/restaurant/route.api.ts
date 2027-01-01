import { handler } from "@/lib/moncafe/server/http";
import { editKnowledge } from "@/lib/moncafe/server/knowledge";
import { isDemoOrg } from "@/lib/moncafe/server/org";
import { record } from "@/lib/moncafe/server/people";
import { applyChange, ChangeError, type RestaurantChange } from "@/lib/moncafe/restaurantChange";

export const dynamic = "force-dynamic";

/** Adds or edits one outlet or menu item (a customer's My restaurant). Mon' Cafe's outlets drive its schedule and keep their own form. */
export const PUT = handler(async (req: Request) => {
  if (isDemoOrg()) return Response.json({ error: "Mon' Cafe's details are changed in its own My restaurant page." }, { status: 400 });
  const c = (await req.json().catch(() => null)) as RestaurantChange | null;
  if (!c || typeof c !== "object") return Response.json({ error: "There was nothing to save." }, { status: 400 });
  try {
    const saved = await editKnowledge((now) => applyChange(now, c));
    const [what, name] = "outlet" in c ? ["outlet", c.outlet.name] : ["menu item", c.item.name];
    await record(req, { action: "restaurant", text: `${c.was ? "Changed" : "Added"} ${what === "outlet" ? "an" : "a"} ${what}`, detail: name.trim() });
    return Response.json(saved);
  } catch (e) {
    if (e instanceof ChangeError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
});

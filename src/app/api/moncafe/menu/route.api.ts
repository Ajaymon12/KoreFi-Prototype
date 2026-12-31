import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { changeMenu, getMenu, MenuError } from "@/lib/moncafe/server/menuBook";
import { cleanDish, cleanPart } from "@/lib/moncafe/menuBook";

export const dynamic = "force-dynamic";

/** The menu and what each item uses (My restaurant → Menu). */
export const GET = handler(async () => Response.json(await getMenu()));

/** { save, parts } adds or changes one item, with the shared parts edited alongside; { remove } takes one off. */
export const PUT = handler(async (req: Request) => {
  const body = ((await req.json().catch(() => null)) ?? {}) as { save?: unknown; parts?: unknown; remove?: unknown };
  const bad = (error: string, status = 400) => Response.json({ error }, { status });
  try {
    if (body.remove !== undefined) {
      const gone = (await getMenu()).dishes.find((d) => d.id === body.remove);
      if (!gone) return bad("That item isn't on the menu any more.", 404);
      const book = await changeMenu({ remove: gone.id });
      await record(req, { action: "restaurant", text: `Took ${gone.name} off the menu` });
      return Response.json(book);
    }
    const save = cleanDish(body.save);
    if (!save) return bad("Give the item a name and a section.");
    const sent = Array.isArray(body.parts) ? body.parts : [];
    const parts = sent.flatMap((p) => cleanPart(p) ?? []);
    if (parts.length !== sent.length) return bad("Each part needs at least one ingredient with an amount.");
    const book = await changeMenu({ save, parts });
    await record(req, { action: "restaurant", text: `Saved ${save.name} on the menu`, ...(parts.length && { detail: `Also changed: ${parts.map((p) => p.name).join(", ")}` }) });
    return Response.json(book);
  } catch (e) {
    if (e instanceof MenuError) return bad(e.message, 409);
    throw e;
  }
});

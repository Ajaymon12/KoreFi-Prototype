import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { changeStockList, getStockList, StockError } from "@/lib/moncafe/server/stockBook";
import { cleanEntry } from "@/lib/moncafe/stockBook";

export const dynamic = "force-dynamic";

/** What the restaurant keeps in stock (My restaurant → Stock). What was counted today is /stock. */
export const GET = handler(async () => Response.json(await getStockList()));

/** { save } adds or changes one item; { remove } takes one off. */
export const PUT = handler(async (req: Request) => {
  const body = ((await req.json().catch(() => null)) ?? {}) as { save?: unknown; remove?: unknown };
  const bad = (error: string, status = 400) => Response.json({ error }, { status });
  try {
    if (body.remove !== undefined) {
      const gone = (await getStockList()).items.find((i) => i.id === body.remove);
      if (!gone) return bad("That item isn't in the stock list any more.", 404);
      const book = await changeStockList({ remove: gone.id });
      await record(req, { action: "restaurant", text: `Took ${gone.name} off the stock list` });
      return Response.json(book);
    }
    const save = cleanEntry(body.save);
    if (!save) return bad("Give the item a name and a section.");
    const book = await changeStockList({ save });
    await record(req, { action: "restaurant", text: `Saved ${save.name} in the stock list` });
    return Response.json(book);
  } catch (e) {
    if (e instanceof StockError) return bad(e.message, 409);
    throw e;
  }
});

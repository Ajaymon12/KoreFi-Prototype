// Keeps the stock list (lib/moncafe/stockBook) as one row (server/oneRow). The Inventory agent and the phone count still
// read the Stock items note, so saving here doesn't change what they count or order. Server only.
import { sameName } from "../menuBook";
import { sizeText, stockItemsOf } from "../inventory";
import { changedStock, cleanStock, isSameItem, MOST_ITEMS, renamedInMenu, type StockBook, type StockChange } from "../stockBook";
import { getKnowledge } from "./knowledge";
import { getMenu, mapMenu, MENU_PIECE } from "./menuBook";
import { readRow, writeRow } from "./oneRow";

export const LIST_PIECE = "stock-list";
export class StockError extends Error {}

/** Until a list is saved, the items in the Stock items note, the same at every outlet. */
async function fromNote(): Promise<StockBook> {
  const k = await getKnowledge();
  return cleanStock({
    items: stockItemsOf(k).map((i) => {
      const unit = i.unit.replace(/\(.*\)/, "").trim();
      const size = sizeText(i).split(" / ")[0];
      const min = i.low ?? (i.keep || undefined);
      const at = { unit: unit === "each" ? "piece" : unit, holds: size, min, most: i.shelf ?? undefined, place: i.place, count: "day", recount: i.high, used: i.use };
      return { id: `note-${i.key.replace(/[^a-z0-9]+/gi, "-")}`, name: i.name, section: "Stock", at: Object.fromEntries(k.outlets.map((o) => [o.name, at])), sellers: i.supplier ? [{ name: i.supplier, size: size ? `${size} ${unit}` : undefined, perCase: i.pack, price: i.price ?? undefined }] : [] };
    }),
  });
}

export async function getStockList(): Promise<StockBook> {
  const saved = await readRow(LIST_PIECE);
  return saved ? cleanStock(saved.meta) : fromNote();
}

/** Saves a whole list over the one there is (bringing in a restaurant's own sheets). */
export const putStockList = (book: StockBook) => write(() => cleanStock(book));

export async function changeStockList(c: StockChange): Promise<StockBook> {
  let was = "";
  const book = await write((now) => {
    if ("save" in c) {
      if (now.items.some((i) => i.id !== c.save.id && sameName(i.name, c.save.name))) throw new StockError(`There's already an item called ${c.save.name}.`);
      if (now.items.length >= MOST_ITEMS && !now.items.some((i) => i.id === c.save.id)) throw new StockError(`KoreFi keeps up to ${MOST_ITEMS} stock items.`);
      was = now.items.find((i) => i.id === c.save.id)?.name ?? "";
    }
    return changedStock(now, c);
  });
  // Recipes name their stock items, so a new name goes into them too. Only a menu with recipes has any to change.
  if ("save" in c && was && !isSameItem(was, c.save.name) && (await readRow(MENU_PIECE))) {
    const [from, to, menu] = [was, c.save.name, await getMenu()];
    if ([...menu.items.map((i) => i.name), ...menu.parts.flatMap((p) => p.lines.map((l) => l.item)), ...menu.dishes.flatMap((d) => d.own.map((l) => l.item))].some((n) => isSameItem(n, from))) await mapMenu((m) => renamedInMenu(m, from, to));
  }
  return book;
}

async function write(next: (now: StockBook) => StockBook): Promise<StockBook> {
  const book = await writeRow(LIST_PIECE, "Stock list", async (meta) => next(meta ? cleanStock(meta) : await fromNote()));
  if (!book) throw new StockError("Someone else is saving the stock list right now. Try again in a moment.");
  return book;
}

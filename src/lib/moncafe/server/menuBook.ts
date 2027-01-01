// Keeps the menu (lib/moncafe/menuBook) as one mc_connections row (piece "menu", the menu in `meta`), so it needs no new
// table. The Menu note the AI steps read is written from it on every save, so the chat and this page say the same.
// Server only.
import { changed, cleanBook, EMPTY_BOOK, MOST_DISHES, sameName, type MenuBook, type MenuChange } from "../menuBook";
import { menuText, parseMenu } from "../menuText";
import { noteMax } from "../knowledge";
import { editKnowledge, getKnowledge } from "./knowledge";
import { readRow, writeRow } from "./oneRow";

export const MENU_PIECE = "menu";
export class MenuError extends Error {}

/** Until a menu is saved, the items named in the Menu note, with nothing about what they use yet. */
async function fromNote(): Promise<MenuBook> {
  const sections = parseMenu((await getKnowledge()).menu);
  return cleanBook({ ...EMPTY_BOOK, dishes: sections.flatMap((s, i) => s.items.map((name, j) => ({ id: `note-${i}-${j}`, name: name.charAt(0).toUpperCase() + name.slice(1), section: s.name || "Menu", uses: [], own: [] }))) });
}

export async function getMenu(): Promise<MenuBook> {
  const saved = await readRow(MENU_PIECE);
  return saved ? cleanBook(saved.meta) : fromNote();
}

const note = (b: MenuBook) => menuText(b.sections.map((name) => ({ name, items: b.dishes.filter((d) => d.section === name).map((d) => d.name) })).filter((s) => s.items.length)).slice(0, noteMax("menu"));

/** Saves a whole menu over the one there is (bringing in a restaurant's own recipes). */
export async function putMenu(book: MenuBook): Promise<MenuBook> {
  return write(() => cleanBook(book));
}

/** Runs a stock item's new name through every recipe (server/stockBook). */
export async function mapMenu(change: (now: MenuBook) => MenuBook): Promise<MenuBook> {
  return write((now) => cleanBook(change(now)));
}

export async function changeMenu(c: MenuChange): Promise<MenuBook> {
  return write((now) => {
    if ("save" in c) {
      if (now.dishes.some((d) => d.id !== c.save.id && sameName(d.name, c.save.name))) throw new MenuError(`There's already an item called ${c.save.name}.`);
      if (now.dishes.length >= MOST_DISHES && !now.dishes.some((d) => d.id === c.save.id)) throw new MenuError(`KoreFi keeps up to ${MOST_DISHES} menu items.`);
    }
    return changed(now, c);
  });
}

async function write(next: (now: MenuBook) => MenuBook): Promise<MenuBook> {
  const book = await writeRow(MENU_PIECE, "Menu", async (meta) => next(meta ? cleanBook(meta) : await fromNote()));
  if (!book) throw new MenuError("Someone else is saving the menu right now. Try again in a moment.");
  await editKnowledge(() => ({ menu: note(book) }));
  return book;
}

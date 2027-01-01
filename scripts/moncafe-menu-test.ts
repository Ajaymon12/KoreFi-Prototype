// The menu's rules (lib/moncafe/menuBook): npx tsx scripts/moncafe-menu-test.ts
import assert from "node:assert/strict";
import { alsoChanges, changed, cleanBook, cleanDish, cleanPart, groupsOf, ingredientCount, search, summary, type MenuBook } from "../src/lib/moncafe/menuBook";

const book: MenuBook = cleanBook({
  sections: ["Mains", "Trays"],
  items: [{ name: "Flour" }, { name: "Sugar" }],
  parts: [
    { id: "dough", name: "Fresh dough", kind: "base", lines: [{ item: "Flour", amount: 100, unit: "g" }, { item: "Sugar", amount: 2, unit: "g" }] },
    { id: "glaze", name: "Glaze", kind: "sauce", lines: [{ item: "sugar", amount: 10, unit: "g" }] },
  ],
  dishes: [
    { id: "bun", name: "Bun", section: "Mains", uses: [{ part: "dough", times: 1 }, { part: "glaze", times: 1 }], own: [] },
    { id: "tray", name: "Bun Tray", section: "Trays", uses: [{ part: "dough", times: 6 }], own: [{ item: "Coke", amount: 1, unit: "piece" }] },
    { id: "gone", name: "Ghost", section: "Mains", uses: [{ part: "nothing", times: 1 }], own: [] },
  ],
});
const [bun, tray, ghost] = book.dishes;
assert.equal(ghost.uses.length, 0, "a part that doesn't exist is dropped");
assert.equal(groupsOf(tray, book)[0].lines[0].amount, 600, "a tray scales its part");
assert.equal(ingredientCount(bun, book), 2, "sugar in two parts counts once");
assert.equal(summary(bun, book), "Fresh dough, glaze");
assert.equal(summary(tray, book), "Fresh dough, 1 Coke");
assert.deepEqual(alsoChanges(["dough"], "bun", book).map((d) => d.id), ["tray"]);
assert.deepEqual(search(book, "coke").map((d) => d.id), ["tray"], "search reads ingredients");

const dough = { ...book.parts[0], lines: [{ item: "Flour", amount: 120, unit: "g" as const }, { item: "Yeast", amount: 1, unit: "g" as const }] };
const next = changed(book, { save: bun, parts: [dough] });
assert.equal(groupsOf(next.dishes[1], next)[0].lines[0].amount, 720, "a shared part changes the tray too");
assert.deepEqual(next.items.map((i) => i.name), ["Flour", "Sugar", "Yeast"], "a new ingredient joins the stock items once");
assert.equal(changed(book, { remove: "bun" }).dishes.length, 2);
assert.equal(cleanDish({ id: "x", name: " ", section: "Mains" }), null);
assert.equal(cleanDish({ id: "x", name: "X", section: "Mains", picture: "https://a.b/c.png" })?.picture, undefined, "only our own or small uploaded pictures");
assert.equal(cleanPart({ id: "p", name: "P", lines: [{ item: "Flour", amount: -1 }] }), null);
console.log("menu: all good");

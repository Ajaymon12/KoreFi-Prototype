// The stock list's rules (lib/moncafe/stockBook): npx tsx scripts/moncafe-stock-list-test.ts
import assert from "node:assert/strict";
import { cleanBook } from "../src/lib/moncafe/menuBook";
import { amount, atOutlet, changedStock, cleanEntry, cleanStock, find, orderedIn, passes, priceInDoubt, priceText, renamedInMenu, sellerNote, settled, sorted, supplierText, usedIn, usual } from "../src/lib/moncafe/stockBook";

const book = cleanStock({
  sections: ["Dry", "Cold"],
  items: [
    { id: "flour", name: "Flour", section: "Dry", at: { North: { unit: "bag", holds: "50 lb", min: 0.5, place: "Shelf 2", count: "day" } }, sellers: [{ name: "Mill", size: "50 lb bag", perCase: 1, price: 40, checks: [{ title: "Check this price", text: "Two bags?", price: true, fix: { price: 20 }, yes: "Use $20", no: "Keep $40" }] }, { name: "Shop", perCase: 6, price: 90 }] },
    { id: "dumpling", name: "Dumpling", section: "Cold", at: { North: { unit: "box", min: 3, place: "Shelf 10", count: "week" } }, sellers: [{ name: "Shop", perCase: 4, price: 12 }] },
    { id: "stew", name: "Stew", section: "Cold", made: true, at: {}, sellers: [{ name: "Shop", perCase: 1 }] },
  ],
});
const [flour, dumpling, stew] = book.items;
assert.equal(amount(0.5, "bag"), "Half a bag");
assert.equal(amount(1, "box"), "1 box");
assert.equal(amount(3, "box"), "3 boxes");
assert.equal(amount(54, "egg"), "54 eggs");
assert.deepEqual([orderedIn(flour), orderedIn(dumpling), orderedIn(stew)], ["Single", "Case of 4", "Not ordered"]);
assert.equal(supplierText(stew), "Made in-house");
assert.equal(stew.sellers.length, 0, "what's made in the kitchen has no supplier");
assert.equal(priceText(flour.sellers[1], "bag"), "$90.00 a case");
assert.equal(sellerNote(flour.sellers[0]), "50 lb bag, ordered one at a time");
assert.deepEqual([atOutlet(flour, "South").unit, atOutlet(flour, "South").min], ["bag", undefined], "another outlet keeps its own numbers");

const check = usual(flour)!.checks![0];
assert.ok(priceInDoubt(flour));
assert.deepEqual(settled(flour.sellers[0], check, true), { name: "Mill", size: "50 lb bag", perCase: 1, price: 20 });
assert.equal(settled(flour.sellers[0], check, false).price, 40, "keeping it only stops the question");

assert.deepEqual(find(book, "shop", "North").map((i) => i.id), ["flour", "dumpling"], "search reads every supplier");
assert.deepEqual(book.items.filter((i) => passes(i, { place: "Not set" }, "North")).map((i) => i.id), ["stew"]);
assert.deepEqual(sorted(book.items, "place", "asc", "North").map((i) => i.id), ["flour", "dumpling", "stew"], "Shelf 2 before Shelf 10");
assert.equal(sorted(book.items, "min", "desc", "North").at(-1)!.id, "stew", "what isn't set stays last");

const menu = cleanBook({ sections: ["Mains"], items: [{ name: "Dumplings" }], parts: [{ id: "p", name: "Filling", kind: "main", lines: [{ item: "Dumplings", amount: 5, unit: "piece" }] }], dishes: [{ id: "a", name: "Soup", section: "Mains", uses: [{ part: "p", times: 1 }], own: [] }, { id: "b", name: "Bread", section: "Mains", uses: [], own: [{ item: "flour", amount: 9, unit: "g" }] }] });
assert.deepEqual(usedIn(dumpling, menu), ["Soup"], "Dumplings on the menu is Dumpling in stock");
const renamed = renamedInMenu(menu, "Dumpling", "Gyoza");
assert.equal(renamed.parts[0].lines[0].item, "Gyoza");
assert.equal(renamed.dishes[1].own[0].item, "flour");

assert.equal(changedStock(book, { remove: "stew" }).items.length, 2);
assert.equal(changedStock(book, { save: { ...flour, name: "Bread flour" } }).items[0].name, "Bread flour");
assert.equal(cleanEntry({ id: "x", name: " ", section: "Dry" }), null);
assert.equal(cleanEntry({ id: "x", name: "X", section: "Dry", sellers: [{ name: "A", perCase: -2, price: -1 }] })!.sellers[0].price, undefined);
console.log("stock list: all good");

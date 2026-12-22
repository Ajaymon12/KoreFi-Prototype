// The manager's chats in the phone app (lib/moncafe/managerChat).
//   npx tsx scripts/moncafe-manager-chat-test.ts
import assert from "node:assert/strict";
import { chatFor, newChats, outletIn, pick, practiceShiftAnswer, put, readChat, stockAnswer, tell, unreadIn } from "../src/lib/moncafe/managerChat";
import { managerMoment, newManager } from "../src/lib/moncafe/managerPractice";
import { COUNT_ITEMS } from "../src/lib/moncafe/stockList";
import type { StockCount } from "../src/lib/moncafe/server/inventory";
import { withCount } from "../src/lib/moncafe/server/stock";

const at = "2026-12-22T12:00:00Z";
const stock = (outlet: string, by: string, counts: Record<string, number>) => withCount(null, { id: outlet, outlet, person: by, items: COUNT_ITEMS, counts } as unknown as StockCount, by, at);
const one = [stock("Hyde Park", "Gia Test", { tofu: 6, cilantro: 9 })];
const two = [...one, stock("71st & Western", "Tessa Boyd", { tofu: 40 })];
const ask = (q: string, all = one) => stockAnswer(q, all, () => "today at 6 PM");

// Stock questions, from the counts.
assert.match(ask("What’s low?")!, /Hyde Park: tofu \(6 units, minimum \d+\)/);
assert.match(ask("how much tofu is left?")!, /^6 units of tofu, counted today at 6 PM\. That’s low/);
assert.match(ask("any cilantro?")!, /^9 bundles of cilantro/);
assert.match(ask("how much ground pork do we have")!, /hasn’t been counted/);
assert.match(ask("who counted?")!, /^Gia counted Hyde Park today at 6 PM, 2 of 11/);
assert.equal(ask("how much tofu", two)!.split("\n").length, 2, "both outlets");
assert.match(ask("how much tofu at western", two)!, /^40 units/);
assert.match(ask("what's low", [])!, /No count has been shared yet/);
for (const q of ["how do we make a matcha latte", "should we order more tofu?", "thanks"]) assert.equal(ask(q), null, q);
assert.equal(outletIn("who is on the 71st", ["Hyde Park", "71st & Western"]), undefined, "a number alone isn't an outlet");

// Which chat.
const names = COUNT_ITEMS.map((i) => i.name);
assert.deepEqual(["Who’s working today?", "What’s open next week?", "Who can cover Friday?", "What’s low?", "how much tofu is left", "is the cilantro ok"].map((q) => chatFor(q, names)), ["shifts", "shifts", "shifts", "stock", "stock", "stock"]);

// Said once; news is unread, what Today asks isn't.
let c = newChats("Marcus Test", 1);
assert.deepEqual([unreadIn(c, "shifts"), unreadIn(c, "stock")], [0, 0]);
const count = { key: "count|a", chat: "stock" as const, text: "Gia counted Hyde Park.", go: "See the stock", quiet: false };
c = tell(c, [count, { key: "late", chat: "shifts", text: "Leo isn’t in yet.", quiet: true }], 2);
assert.deepEqual([unreadIn(c, "shifts"), unreadIn(c, "stock"), c.msgs.shifts.length], [0, 1, 2]);
assert.equal(tell(c, [count], 3), c, "nothing new: the same chats");
c = readChat(c, "stock");
assert.equal(unreadIn(c, "stock"), 0);
assert.equal(readChat(c, "stock"), c);
const m = c.msgs.stock.at(-1)!;
assert.deepEqual([m.about, m.choices], ["count|a", [{ id: "open", label: "See the stock" }]]);
c = pick(c, "stock", m.id, "open");
assert.equal(c.msgs.stock.at(-1)!.picked, "open");
assert.equal(pick(c, "stock", m.id, undefined).msgs.stock.at(-1)!.picked, undefined);
for (let i = 0; i < 300; i++) c = put(c, "stock", { who: "korefi", text: String(i) }, i);
assert.deepEqual([c.msgs.stock.length, unreadIn(c, "stock")], [200, 200]);

// Practice answers follow the practice day.
const day = newManager("Marcus Test", ["Hyde Park"], "2026-12-22");
assert.match(practiceShiftAnswer("who’s late?", day), /Everyone is in/);
assert.match(practiceShiftAnswer("what’s open next week?", day), /isn’t planned/);
const late = managerMoment(day, "late", new Date(at)).state;
assert.doesNotMatch(practiceShiftAnswer("who’s late?", late), /^Everyone is in at Hyde Park/);
assert.match(practiceShiftAnswer("tell me a joke", day), /In practice I can tell you/);
console.log("✓ the manager's chats: stock answers, routing, said once, unread, practice");

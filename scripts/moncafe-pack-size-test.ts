// Checks fried shallot, which comes in more than one pack size: what's asked, what's written down, and the grams shown.
// Nothing is sent or saved. Run: npx tsx scripts/moncafe-pack-size-test.ts   (add "show" to print the calls)
import assert from "node:assert/strict";
import { callSummary, countCallTurn, fixCount, packsAre, startCall, voiceSaid } from "../src/lib/moncafe/server/countCall";
import { packsFor } from "../src/lib/moncafe/inventory";
import { inLanguage } from "../src/lib/moncafe/languages";
import { answerFromCount, itemFacts } from "../src/lib/moncafe/server/countQuestions";
import type { StockCount } from "../src/lib/moncafe/server/inventory";
import { countsIn } from "../src/lib/moncafe/spoken";
import { stockAmount } from "../src/lib/moncafe/stock";
import { withCount } from "../src/lib/moncafe/server/stock";
import { COUNT_ITEMS } from "../src/lib/moncafe/stockList";

const show = process.argv.includes("show");
const K = "friedshallot";
const item = COUNT_ITEMS.find((i) => i.key === K)!;
const ASK = (n: number | string) => `${n} fried shallot. Which pack size?`;
/** Each line, what KoreFi says, and the count units after it (undefined: nothing written down). */
function run(name: string, turns: [string, string | RegExp, number?][], more: Partial<StockCount> = {}, chat = false) {
  if (show) console.log(`\n${name}`);
  const c: StockCount = { id: "1", outlet: "Hyde Park", date: "2026-12-29", person: "Nora Kim", chat: "", state: "asked", items: COUNT_ITEMS, counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0, ...more };
  let now = Date.UTC(2026, 11, 29, 15);
  startCall(c, new Date(now), true);
  c.call!.chat = chat;
  for (const [t, say, n] of turns) {
    now += 12_000;
    const r = countCallTurn(c, t, new Date(now));
    if (show) console.log(`  Nora: ${t}\n  KoreFi: ${r.say || "-"}  [${c.counts[K] ?? ""}]`);
    if (typeof say === "string") assert.equal(r.say, say, `${name}: ${t}`);
    else assert.match(r.say, say, `${name}: ${t}`);
    assert.equal(c.counts[K], n, `${name}: ${t}`);
  }
  return c;
}
const packs = (c: StockCount) => c.call!.packs?.[K];

// A number alone is asked about, once, and only for this item.
let c = run("the small ones", [["5 fried shallot", ASK(5)], ["300", "That's 1,500 grams of fried shallot.", 1.5]]);
assert.deepEqual(packs(c), { 300: 5 });
for (const a of ["300 grams", "the small ones", "three hundred", "they're the 300 gram packs", "5 of the 300"]) run(a, [["fried shallot five", ASK(5)], [a, "That's 1,500 grams of fried shallot.", 1.5]]);
for (const a of ["1,000 grams", "the big ones", "one kilo", "1000"]) run(a, [["fried shallot 2 packs", ASK(2)], [a, "That's 2,000 grams of fried shallot.", 2]]);
run("another size", [["fried shallot 2", ASK(2)], ["500 grams", "That's 1,000 grams of fried shallot.", 1]]);
run("other items", [["fried garlic 5, tofu 7", ""], ["2 garlic", /Fried garlic is 5 units already/]]);

// Both sizes on the shelf.
c = run("both", [["5 fried shallot", ASK(5)], ["2 packs of 1,000 grams and 5 packs of 300 grams", "That's 3,500 grams of fried shallot.", 3.5]]);
assert.deepEqual(packs(c), { 1000: 2, 300: 5 });
run("both, the size first", [["5 fried shallot", ASK(5)], ["1,000 gram packs 2, 300 gram packs 5", "That's 3,500 grams of fried shallot.", 3.5]]);
run("not asked", [["2 big and 5 small fried shallot, tofu 7", "That's 3,500 grams of fried shallot.", 3.5]]);
run("one after the other", [["5 fried shallot", ASK(5)], ["2 are big", `That's 2,000 grams of fried shallot. ${ASK(3)}`, 2], ["small", /2,900 grams in all/, 2.9]]);
run("a weight", [["fried shallot 3500 grams", "", 3.5]]);
run("a case", [["fried shallot 1 case", "", 12]]);
run("none", [["fried shallot zero", "", 0]]);

// The size after a pause, or before the name. Never one pack's weight for the whole count.
for (const t of ["fried shallot 4 packs, 300 grams", "fried shallot four packs, each one is 300 grams", "fried shallot 300 grams, 4 packs", "4 packs of fried shallot, 300 gram", "4 fried shallot, 300 grams each", "fried shallot 4 units, one unit is 300 grams", "fried shallot 4 300 grams", "300 gram fried shallot 4", "300 gram packs of fried shallot, 4", "4 packs of 300 gram fried shallot", "fried shallot 4 packs. They're 300 grams."]) run(t, [[t, "That's 1,200 grams of fried shallot.", 1.2]]);
run("their weight together", [["fried shallot 4 packs, 1200 grams", "That's 1,200 grams of fried shallot.", 1.2]]);
c = run("next to another item", [["tofu 4, 300 grams of fried shallot", "", 0.3]]);
assert.equal(c.counts.tofu, 4);
c = run("another item after it", [["fried shallot 300 grams, 4 tofu", "", 0.3]]);
assert.equal(c.counts.tofu, 4);
run("not that size", [["4 fried shallot", ASK(4)], ["it's not 1000 grams, it's 300 grams", "That's 1,200 grams of fried shallot.", 1.2]]);
run("the wrong size", [["4 big fried shallot", "That's 4,000 grams of fried shallot.", 4], ["no, they're 300 gram packs", "Changed fried shallot to 1,200 grams.", 1.2]]);

// They carry on, take it back, or change their mind.
c = run("carries on", [["5 fried shallot", ASK(5)], ["tofu 7", ""], ["the 300", "That's 1,500 grams of fried shallot.", 1.5]]);
assert.equal(c.counts.tofu, 7);
c = run("another item's weight", [["5 fried shallot", ASK(5)], ["fried garlic", ""], ["300 grams", "That's 1 unit of fried garlic."]]);
assert.equal(c.counts.friedgarlic, 1);
run("a new number", [["5 fried shallot", ASK(5)], ["6", ASK(6)], ["small", "That's 1,800 grams of fried shallot.", 1.8]]);
c = run("scratch", [["tofu 7", ""], ["5 fried shallot", ASK(5)], ["scratch that", "OK."], ["300", "Which item is that for?"]]);
assert.equal(c.counts.tofu, 7);
c = run("another item", [["tofu 7", ""], ["5 fried shallot", ASK(5)], ["no, that was fried garlic", "Moved 5 to fried garlic."]]);
assert.deepEqual([c.counts.tofu, c.counts.friedgarlic], [7, 5]);
run("moved to it", [["fried garlic 5", ""], ["no, that was fried shallot", ASK(5)], ["small", "That's 1,500 grams of fried shallot.", 1.5]]);
run("two more", [["2 big fried shallot", "That's 2,000 grams of fried shallot.", 2], ["2 more fried shallot", ASK(2), 2], ["small", "Fried shallot, 2,600 grams in all.", 2.6]]);
run("add or change", [["2 big fried shallot", "That's 2,000 grams of fried shallot.", 2], ["fried shallot 5 small", "Fried shallot is 2,000 grams already. Add 1,500 grams, or change it to 1,500 grams?", 2], ["Add it", "Fried shallot, 3,500 grams in all.", 3.5]]);
run("change", [["2 big fried shallot", "That's 2,000 grams of fried shallot.", 2], ["fried shallot 5 small", /already/, 2], ["Change it", "Changed fried shallot to 1,500 grams.", 1.5]]);

// "That's all" with the size still missing: asked again once, and never guessed.
c = run("that's all", [["5 fried shallot", ASK(5)], ["that's all", ASK(5)], ["that's all", /^OK, I've saved what you counted/]]);
assert.ok(!(K in c.counts));
const rest = Object.fromEntries(COUNT_ITEMS.filter((i) => i.key !== K).map((i) => [i.key, 5]));
run("the last item", [["5 fried shallot", ASK(5)], ["small", "That's 1,500 grams of fried shallot. That's everything. Does it all look right?", 1.5], ["fried shallot 6", ASK(6), 1.5], ["small", /Changed it/, 1.8], ["yes", /Thanks/, 1.8]], { counts: { ...rest } });
run("in a message", [["5 fried shallot", ASK(5)], ["300 grams", "That's 1,500 grams of fried shallot.", 1.5]], {}, true);

// The live voice's own words never set it, and the phone shows no number while the size is missing.
c = run("live voice", [["5 fried shallot", ASK(5)]]);
voiceSaid(c, "Got it, 5 units of fried shallot.", new Date());
assert.ok(!(K in c.counts));
assert.deepEqual(countsIn("5 fried shallot", COUNT_ITEMS), {});
assert.deepEqual(countsIn("2 big and 5 small fried shallot", COUNT_ITEMS), { [K]: 3.5 });

// By hand, and what the packs were.
c = run("by hand", [["fried shallot 10 small", "That's 3,000 grams of fried shallot.", 3]]);
assert.deepEqual(packs(c), { 300: 10 });
assert.equal(fixCount(c, K, 3.5, undefined, false, { 1000: 2, 300: 5 })?.say, "Fried shallot, 3,500 grams in all.");
assert.deepEqual([c.counts[K], packs(c)], [3.5, { 1000: 2, 300: 5 }]);
assert.ok(!packsAre(item, 3, packs(c)));
assert.deepEqual([packsFor([1000, 300], 3500), packsFor([1000, 300], 1500), packsFor([1000, 300], 0)], [{ 1000: 2, 300: 5 }, { 1000: 0, 300: 5 }, { 1000: 0, 300: 0 }]);

// Read out, summed up, and shared.
c = run("low", [["fried shallot 5 small", "That's 1,500 grams of fried shallot.", 1.5]]);
assert.match(callSummary(c).staff, /Fried shallot 1,500 grams/);
assert.match(callSummary(c).manager, /fried shallot 1,500 grams \(minimum 2,000 grams\)/);
const line = withCount(null, c, "Nora", "2026-12-29T15:00:00Z").items.find((i) => i.key === K)!;
assert.deepEqual([line.count, stockAmount(line, line.count!)], [1.5, "1,500 g"]);
assert.equal(answerFromCount(c, "how big is a pack of fried shallot")?.say, "Fried shallot comes in packs of 1,000 grams and 300 grams.");
assert.match(itemFacts(item), /1,000 grams and 300 grams/);
run("Spanish", [["chalota frita cinco", ASK(5)], ["las pequeñas", "That's 1,500 grams of fried shallot.", 1.5]]);
run("Thai", [["หอมเจียว 5", ASK(5)], ["300 กรัม", "That's 1,500 grams of fried shallot.", 1.5]]);
for (const l of ["es", "th"] as const) assert.ok(!/which|pack|shallot/i.test(inLanguage(ASK(5), l)), inLanguage(ASK(5), l));
{
  const c = run("hung up without saying", [["5 fried shallot", ASK(5)]]);
  assert.equal(startCall(c, new Date(), true), `Welcome back, Nora. ${ASK(5)}`);
  assert.match(countCallTurn(c, "300", new Date()).say, /1,500 grams/);
}
console.log("✓ fried shallot in two pack sizes");

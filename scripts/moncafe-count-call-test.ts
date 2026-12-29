// Checks the stock count by talking (lib/moncafe/server/countCall): what's heard, what's said back, and the summaries.
// Nothing is sent or saved. Run: npx tsx scripts/moncafe-count-call-test.ts   (add "show" to print the calls)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spokenLines, VOICES } from "../src/lib/moncafe/countVoices";
import { inLanguage } from "../src/lib/moncafe/languages";
import { stockItemsOf } from "../src/lib/moncafe/inventory";
import { emptyStore, type Ctx } from "../src/lib/moncafe/server/cover";
import { callSummary, countCallTurn, numberFor, voiceSaid, endCall, fixCount, listFromNow, startCall, toTodaysList } from "../src/lib/moncafe/server/countCall";
import { inventorySays, type StockCount } from "../src/lib/moncafe/server/inventory";
import { STARTER } from "../src/lib/moncafe/server/knowledge";
import { localDay } from "../src/lib/moncafe/server/phrases";
import { COUNT_ITEMS as LIST } from "../src/lib/moncafe/stockList";
import { countsIn, digits, readSpoken, splitQuestions, stopIn } from "../src/lib/moncafe/spoken";
import { seal, unseal } from "../src/lib/moncafe/server/seal";

// Every item in one pack size here. Which size it is, for what comes in two: moncafe-pack-size-test.
const oneSize = (all: typeof LIST) => all.map((i) => ({ ...i, sizes: undefined }));
const COUNT_ITEMS = oneSize(LIST);
const show = process.argv.includes("show");
const all18 = oneSize(stockItemsOf(STARTER));
// The question-by-question checks use the seven cafe items; saying the list uses all of them.
const items = all18.slice(0, 7);
const item = (name: string) => items.find((i) => i.name === name)!;
const start = new Date(2026, 11, 21, 7);
const state = (c: StockCount) => c.state;
// Sulafat's newest lines wait for the free recording limit; until then a backup voice reads them. Remove it here once they're recorded.
const WAITING = ["sulafat"];
const banks = VOICES.filter((v) => !WAITING.includes(v.id)).map((v) => {
  assert.ok(existsSync(`public/phone/voices/${v.id}.mp3`), v.id);
  return JSON.parse(readFileSync(`public/phone/voices/${v.id}.json`, "utf8")) as Record<string, number[]>;
});
/** What KoreFi says on every call has a recording, in every voice. Sizes, answers and checks are different each time: read live. */
const LIVE = / already\. Add | in all\.|^(?:Took off|Moved|I put zero|About how much|In the|On (?:Main|the)|Put zero|Noted for|Low: |The minimum|Which one, |Is \S+ \d|How many good|Marinated|I don't have the last|I need today|There's nothing)| is (?:zero|back to)|^\d.*\? Is that right|^(?:One|A case|You said|So far|This is|Yes, I|Not yet|Say |If there|Nothing)|^[\d.]+ \w+ of|I don't have|Which item\?|(?:(?:is|are) (?:in|on) (?:the|Main)|so I noted it|comes one)/;
const recorded = (say: string) => {
  if (LIVE.test(say)) return say;
  for (const l of spokenLines(say)) for (const b of banks) assert.ok(b[l], `no recording of "${l}" (from "${say}")`);
  return say;
};
const setup = (items = all18.slice(0, 7), listing = false) => {
  const c: StockCount = { id: "1", outlet: "Hyde Park", date: localDay(start), person: "Nora Kim", chat: "owner", state: "asked", items, counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0 };
  let now = start.getTime();
  const log = (who: string, t: string) => show && console.log(`${who}: ${t}`);
  const open = () => {
    const t = startCall(c, new Date(now), listing);
    log("\nKoreFi", recorded(t));
    return t;
  };
  const says = (t: string) => {
    now += 12_000;
    log("  Nora", t);
    const r = countCallTurn(c, t, new Date(now));
    log("KoreFi", recorded(r.say));
    return r;
  };
  return { c, open, says, at: () => new Date(now) };
};

// Numbers in words.
for (const [t, want] of [
  ["fifteen", "15"], ["fifty", "50"], ["twenty-four", "24"], ["twenty four avocados", "24 avocados"], ["a hundred and fifty", "150"], ["one hundred twenty five", "125"], ["two hundred", "200"],
  ["two and a half", "2.5"], ["half a dozen", "6"], ["two dozen", "24"], ["six and four", "6 and 4"], ["half a bag", "0.5 bag"], ["1,200", "1200"],
]) assert.equal(digits(t), want, t);

for (const [t, want] of [
  ["a quarter of a bag", "0.25 bag"], ["half a bag of bell pepper", "0.5 bag of bell pepper"], ["two and a quarter", "2.25"], ["three quarters of a bag", "0.75 bag"], ["one and three quarters", "1.75"],
  ["zero point two five", "0.25"], ["point seven", "0.7"], ["0.25", "0.25"], ["two and a half bags", "2.5 bags"],
]) assert.equal(digits(t), want, t);

// What was said, in any order.
const heard = (t: string, current?: string) => {
  const r = readSpoken(t, items, current ? item(current) : undefined);
  return [...r.said.map((s) => `${s.item.name} ${s.qty}${s.unit && ` ${s.unit}`}`), ...r.bare.map((b) => `? ${b.qty}${b.unit && ` ${b.unit}`}`), ...r.unknown.map((u) => `unknown ${u}`), ...r.unclear.map((u) => `unclear ${u.qty}`)].join(" | ");
};
for (const [t, want, current] of [
  ["Six. And four oat milk.", "Oat milk 4 | ? 6", "Whole milk"],
  ["six whole milk four oat milk", "Whole milk 6 | Oat milk 4"],
  ["whole milk 6 oat milk 4", "Whole milk 6 | Oat milk 4"],
  ["whole milk 6 gallons oat milk 4 cartons", "Whole milk 6 gallons | Oat milk 4 cartons"],
  ["Whole milk, 6, oat milk, four", "Whole milk 6 | Oat milk 4"],
  ["two cases", "? 2 cases", "Whole milk"],
  ["uh we've got like six left", "? 6", "Whole milk"],
  ["6 milk", "Oat milk 6", "Oat milk"],
  ["6 milk", "unclear 6", "Matcha"],
  ["six and four-oaked milk", "? 6 | unclear 4", "Whole milk"],
  ["six and four milk", "? 6 | unclear 4", "Whole milk"],
  ["coffee three", "Espresso beans 3"],
  // How the transcriber really wrote down test recordings.
  ["six and four old milk", "? 6 | unclear 4", "Whole milk"],
  ["6 and 4 oats milk", "Oat milk 4 | ? 6", "Whole milk"],
  ["015", "? 15", "Avocados"],
  ["Nu 15", "? 15", "Avocados"],
  ["suitcases", "", "Butter croissants"],
  ["fifteen, no, sixteen", "? 16", "Avocados"],
  ["avocados fifteen I mean sixteen", "Avocados 16"],
  ["5 not 6", "? 5", "Matcha"],
  ["no matcha", "Matcha 0"],
  ["we're out of matcha", "Matcha 0"],
  ["none", "? 0", "Matcha"],
  ["no, five", "? 5", "Matcha"],
  ["five sugar", "unknown sugar", "Matcha"],
  ["the last one was wrong, avocados twenty", "Avocados 20"],
  ["twenty butter croissants and twelve almond", "Butter croissants 20 | Almond croissants 12"],
] as [string, string, string?][]) assert.equal(heard(t, current), want, t);

// A whole count: several at once, cases, an odd number, the last check, a correction, both summaries.
{
  const { c, open, says } = setup();
  assert.equal(open(), "Hi Nora. How many gallons of whole milk?");
  assert.equal(says("Six. And four oat milk.").say, "And espresso beans, how many bags?");
  assert.equal(says("three").say, "And matcha, how many tins?");
  says("one");
  assert.equal(says("two cases").say, "And almond croissants?");
  says("twelve");
  assert.equal(says("a hundred and fifty").say, "150 avocados? You usually have up to 60. Is that right?");
  assert.ok(!("avocados" in c.counts), "an odd number waits for a yes");
  assert.equal(c.counts[item("Butter croissants").key], 48);
  assert.equal(says("no, fifteen").say, "That's everything. Does it all look right?");
  assert.equal(c.counts.avocados, 15);
  assert.equal(state(c), "asked", "not done until the last check is confirmed");
  assert.equal(says("no").say, "Which one is wrong? Say the item and the right number.");
  assert.equal(says("oat milk five").say, "Changed it. Is everything else right?");
  assert.equal(says("repeat").say, "That's everything. Does it all look right?");
  const last = says("yes that's right");
  assert.ok(last.end && state(c) === "counted");
  const s = callSummary(c);
  assert.match(s.staff, /7 of 7 counted for Hyde Park\n• Whole milk 6 gallons/);
  assert.equal(s.manager, "📞 Nora counted all 7 items by call in 2 minutes. 1 odd number checked, 1 correction.");
  if (show) console.log(`\n${s.staff}\n\n${s.manager}`);
}
// An odd number that's right; skip, repeat, noise; finishing early leaves the count open for a message.
{
  const { c, open, says } = setup();
  open();
  assert.match(says("ninety").say, /^90 gallons of whole milk\?/);
  assert.match(says("yes").say, /^OK\. And oat milk, how many cartons\?$/);
  assert.equal(says("can you repeat that").say, "How many cartons of oat milk?");
  assert.match(says("skip").say, /come back to it\. And espresso beans, how many bags\?/);
  assert.equal(says("blah blah").say, "Sorry, I didn't catch that. How many bags of espresso beans?");
  assert.equal(says("three four").say, "I heard more than one number. How many bags of espresso beans?");
  assert.match(says("four gallons").say, /^How many bags of espresso beans\?/);
  assert.equal(says("five sugar").say, "Sugar isn't on the list. How many bags of espresso beans?");
  says("three, matcha one, butter croissants ten, almond croissants five, avocados ten");
  assert.equal(c.call!.asking, "oatmilk", "skipped items come back at the end");
  const r = says("finish");
  assert.equal(r.say, "OK, I've saved what you counted. Send me oat milk when you can. Bye.");
  assert.ok(r.end && c.state === "asked");
  assert.match(callSummary(c).staff, /Not counted: Oat milk/);
}
// Units say which item; a name that fits two is asked about, and nothing is guessed.
{
  const { c, open, says } = setup();
  open();
  assert.equal(says("six and four-oaked milk").say, "Is 4 for whole milk or oat milk? Say the name with the number.");
  assert.deepEqual(c.counts, { wholemilk: 6 });
  assert.equal(says("three bags and one tin of matcha").say, "Got it. And oat milk, how many cartons?");
}
// The call drops: tapping again carries on. Hanging up after the last number finishes the count.
{
  const { c, open, says, at } = setup();
  open();
  says("whole milk six, oat milk four");
  endCall(c, at());
  assert.equal(open(), "Welcome back, Nora. How many bags of espresso beans?");
  says("three");
  says("one");
  says("ten");
  says("five");
  says("ten");
  assert.equal(state(c), "asked");
  endCall(c, at());
  assert.equal(state(c), "counted");
}
// Saying the whole list: KoreFi only listens, then checks once.
const quick = "vegetable oil 2, fried shallot 1 case and 3, fried garlic 5, ground pork 4 bags, tofu 3 cases plus 7, cilantro 6 bundles, thai basil a quarter of a bag, bell pepper half a bag, thai green chili 0.7, chicken breast 2 cases and 1, chicken thigh zero";
{
  const { c, open, says } = setup(all18, true);
  assert.equal(open(), "Hi Nora. Tell me what you have, in any order.");
  assert.equal(says("Whole milk six, oat milk four.").say, "");
  assert.equal(says(quick).say, "");
  const n = (name: string) => c.counts[all18.find((i) => i.name === name)!.key];
  assert.deepEqual(
    ["Vegetable oil", "Fried shallot", "Fried garlic", "Ground pork", "Tofu", "Cilantro", "Thai basil", "Bell pepper", "Thai green chilli", "Raw chicken breast", "Raw chicken thigh"].map(n),
    [2, 15, 5, 4, 43, 6, 0.25, 0.5, 0.7, 9, 0],
  );
  assert.equal(says("a hundred and fifty avocados").say, "150 avocados? You usually have up to 60. Is that right?", "an odd number is checked at the next pause");
  assert.equal(says("Behind you! Hot pan.").say, "", "the kitchen talking");
  assert.equal(says("espresso beans three, matcha one, butter croissants twenty, almond croissants twelve").say, "", "asked once: they can finish what they're doing first");
  assert.equal(says("no, fifteen").say, "That's everything. Does it all look right?");
  assert.ok(says("yes").end && c.state === "counted");
  assert.match(callSummary(c).staff, /18 of 18 counted[^]*• Thai basil 0\.25 bags[^]*• Raw chicken thigh 0 bags/);
}
// Pauses: a name waits for its number, and a number for its name.
{
  const { c, open, says } = setup(all18, true);
  open();
  assert.equal(says("Whole milk").say, "");
  assert.equal(c.call!.asking, "wholemilk");
  assert.equal(says("six").say, "");
  assert.equal(says("oat milk four, matcha").say, "");
  assert.equal(says("one").say, "");
  assert.equal(says("three").say, "Which item is that for?");
  assert.equal(says("espresso beans").say, "");
  assert.equal(says("chicken four").say, "Is 4 for raw chicken breast or raw chicken thigh? Say the name with the number.");
  assert.equal(says("thigh").say, "");
  assert.deepEqual(c.counts, { wholemilk: 6, oatmilk: 4, matcha: 1, espressobeans: 3, rawchickenthigh: 4 });
  assert.equal(says("four gallons of tofu").say, "How many units of tofu?");
  assert.equal(says("two cases").say, "");
  assert.equal((c.counts as Record<string, number>).tofu, 24);
  assert.equal(says("five sugar").say, "Sugar isn't on the list.");
  assert.equal(says("three four").say, "I heard more than one number. Say the name with the number.");
  // Done, with some missing: they're named together, never asked one by one.
  assert.equal(says("that's all").say, "I still need a few more. Tell me the rest, in any order.");
  assert.equal(says("ten butter croissants, almond croissants five").say, "");
  assert.equal(says("avocados ten").say, "", "no question after an answer");
  // The second time, it's finished without them.
  const r = says("that's all");
  assert.equal(r.say, "OK, I've saved what you counted. Send me the rest when you can. Bye.");
  assert.ok(r.end && c.state === "asked");
}
// Only a few left: they're named.
{
  const { c, open, says } = setup(all18, true);
  open();
  says(quick);
  says("whole milk 6, oat milk 4, espresso beans 3, butter croissants 20");
  assert.equal(says("that's all").say, "I still need matcha, almond croissants and avocados. Tell me the rest, in any order.");
  assert.equal(says("matcha 1, almond croissants 12, avocados 15").say, "That's everything. Does it all look right?");
  assert.ok(says("yes").end && c.state === "counted");
}
// A dropped call, a last number said with "that's all", and numbers set by hand.
{
  const { c, open, says, at } = setup(all18, true);
  open();
  says("whole milk six, oat milk four");
  assert.equal(fixCount(c, "tofu", 7.25)?.say, "");
  assert.equal(c.counts.tofu, 7.25);
  endCall(c, at());
  assert.equal(open(), "Welcome back, Nora. Tell me the rest, in any order.");
  assert.match(says("matcha one and that's all").say, /^I still need a few more\. Tell me the rest, in any order\.$/);
  assert.equal(c.counts.matcha, 1);
}
// An odd number is checked, then they go straight back to the list. A name still waits for its number.
{
  const { c, open, says } = setup(all18, true);
  open();
  says("a hundred and fifty avocados, bell pepper");
  assert.equal(says("yes").say, "OK.");
  says("bell pepper");
  assert.equal(says("two and a half").say, "");
  assert.deepEqual([c.counts.avocados, c.counts.bellpepper], [150, 2.5]);
  // No call ever asks item by item.
  for (const t of ["tofu 3", "skip", "that's all"]) assert.doesNotMatch(says(t).say, /^And |How many/);
}
// In the chat: an odd number is checked straight away, "that's all" names what's left before it finishes, and more can follow.
{
  const { c, open, says } = setup(all18, true);
  open();
  c.call!.chat = true;
  assert.equal(says("whole milk 6, oat milk 4").say, "");
  assert.match(says("avocados 150, matcha 1").say, /^150 avocados\?/);
  assert.equal(says("No, 15").say, "I still need a few more. Tell me the rest, in any order.");
  assert.match(says("that's all").say, /^I still need a few more/);
  assert.ok(says("that's all").end);
  assert.equal(says("tofu 7").say, "");
  assert.deepEqual([c.counts.tofu, c.counts.avocados, c.state], [7, 15, "asked"]);
}
// The kitchen's daily sheet, as staff say it.
{
  assert.equal(COUNT_ITEMS.length, 11);
  const { c, open, says } = setup(COUNT_ITEMS, true);
  const n = (key: string) => c.counts[key];
  assert.equal(open(), "Hi Nora. Tell me what you have, in any order.");
  // Another size is turned into units, and said back.
  assert.equal(says("300g of fried garlic").say, "That's 1 unit of fried garlic.");
  assert.equal(says("fried garlic").say, "");
  assert.equal(says("six hundred grams").say, "Fried garlic is 1 unit already. Add 2, or change it to 2?", "more of it, or a mistake: only they know");
  assert.equal(says("change it").say, "Changed fried garlic to 2 units.");
  assert.equal(says("fried shallot, two kilos").say, "", "the same number either way");
  assert.equal(says("ground pork twenty pounds, bell pepper 10 lb").say, "That's 2 bags of ground pork and 2 bags of bell pepper.");
  assert.equal(says("cilantro 3 bundles").say, "", "a plain count is met with silence");
  // Pieces and corrections, without the name again.
  assert.equal(says("tofu three cases").say, "");
  assert.equal(says("plus seven").say, "");
  assert.equal(n("tofu"), 43);
  assert.equal(says("no, forty four").say, "Changed tofu to 44 units.");
  assert.equal(n("tofu"), 44);
  // Too many, checked straight away, while they can still see the shelf.
  assert.equal(says("fifty bags of thai basil").say, "50 bags of thai basil? Is that right?");
  assert.equal(says("no, three").say, "");
  assert.equal(n("thaibasil"), 3);
  assert.equal(says("vegetable oil ninety").say, "90 units of vegetable oil? Is that right?");
  assert.equal(says("no").say, "How many units of vegetable oil?");
  assert.equal(says("five").say, "");
  assert.equal(says("that's all").say, "I still need thai green chilli, raw chicken breast and raw chicken thigh. Tell me the rest, in any order.");
  assert.equal(says("green chili half a bag, chicken breast 2 cases, chicken thigh 5").say, "That's everything. Does it all look right?");
  assert.equal(says("read it back").say, "So far: vegetable oil 5, fried shallot 2, fried garlic 2, ground pork 2, tofu 44, cilantro 3, thai basil 3, bell pepper 2, thai green chilli 0.5, raw chicken breast 8, raw chicken thigh 5.");
  assert.ok(says("yes").end && c.state === "counted");
}
// What really happens in a kitchen (docs/stock-count-edge-cases.md).
{
  type Step = [string, string, Record<string, number>?];
  const kitchen = (name: string, steps: Step[], prev?: Record<string, number>) => {
    const { c, open, says } = setup(COUNT_ITEMS, true);
    if (prev) c.prev = prev;
    open();
    for (const [t, want, counts] of steps) {
      assert.equal(says(t).say, want, `${name}: ${t}`);
      if (counts) assert.deepEqual({ ...c.counts }, counts, `${name}: ${t}`);
    }
    return c;
  };
  // The same item in more than one place adds up. The same place again is a correction.
  kitchen("two places", [["tofu 3 in the walk-in", "", { tofu: 3 }], ["tofu 2 on the line", "Tofu, 5 units in all.", { tofu: 5 }], ["tofu 4 in the walk-in", "Tofu, 6 units in all.", { tofu: 6 }]]);
  kitchen("one breath", [["tofu 3 in the walk-in, tofu 2 on the line", "Tofu, 5 units in all.", { tofu: 5 }]]);
  kitchen("its own place", [["cilantro 2", ""], ["cilantro 3 in the freezer", "Cilantro, 5 bundles in all.", { cilantro: 5 }]]);
  kitchen("where they are", [["OK, the freezer", ""], ["ground pork 2, tofu 1", ""], ["now the fridge", ""], ["tofu 4", "Tofu, 5 units in all.", { groundpork: 2, tofu: 5 }]]);
  kitchen("more", [["tofu 3", ""], ["two more tofu", "Tofu, 5 units in all."], ["another case of tofu", "Tofu, 17 units in all."], ["ground pork 2 bags", ""], ["plus 5 pounds", "Ground pork, 2.5 bags in all.", { tofu: 17, groundpork: 2.5 }]]);
  kitchen("add", [["tofu 3", ""], ["tofu 2", "Tofu is 3 units already. Add 2, or change it to 2?", { tofu: 3 }], ["cilantro 4", ""], ["Add 2", "Tofu, 5 units in all.", { tofu: 5, cilantro: 4 }]]);
  kitchen("change", [["tofu 3", ""], ["tofu 2", "Tofu is 3 units already. Add 2, or change it to 2?"], ["Change to 2", "Changed tofu to 2 units.", { tofu: 2 }], ["tofu 2", ""], ["no, tofu 4", "Changed tofu to 4 units.", { tofu: 4 }]]);
  kitchen("the total", [["tofu 3", ""], ["tofu 5", "Tofu is 3 units already. Add 5, or change it to 5?"], ["5", "Changed tofu to 5 units.", { tofu: 5 }]]);
  kitchen("odd packs", [["fried garlic 3 rows of 4", "", { friedgarlic: 12 }], ["ground pork 2 bags and 3 pounds", "Ground pork, 2.3 bags in all."], ["thai basil a bag and a half", ""], ["bell pepper one and a third bags", ""], ["tofu one two three four five", "", { friedgarlic: 12, groundpork: 2.3, thaibasil: 1.5, bellpepper: 1.33, tofu: 5 }]]);
  kitchen("open bags", [["thai basil almost empty", "About how much thai basil? A quarter, or a half?", {}], ["a quarter", "", { thaibasil: 0.25 }], ["bell pepper seven tenths", "", { thaibasil: 0.25, bellpepper: 0.7 }], ["almost out of cilantro", "About how much cilantro? A quarter, or a half?"]]);
  kitchen("a range", [["cilantro 4 or 5", "Is cilantro 4 or 5?", {}], ["five", "", { cilantro: 5 }]]);
  kitchen("taking back", [["tofu 7", ""], ["cilantro 3", ""], ["scratch that", "Took off cilantro.", { tofu: 7 }], ["no, tofu 9", "Changed tofu to 9 units."], ["undo", "Tofu is back to 7 units.", { tofu: 7 }], ["take 2 off the tofu", "Tofu, 5 units in all.", { tofu: 5 }], ["scratch that 6", "Changed tofu to 6 units.", { tofu: 6 }]]);
  kitchen("a mix-up", [["chicken breast 5", ""], ["no, that was thigh", "Moved 5 to raw chicken thigh.", { rawchickenthigh: 5 }]]);
  kitchen("spoiled", [["thai basil 3 bags but one is bad", "Thai basil, 2 bags in all.", { thaibasil: 2 }], ["cilantro 6", ""], ["2 bundles of cilantro went bad", "Cilantro, 4 bundles in all.", { thaibasil: 2, cilantro: 4 }], ["the bell pepper is rotten", "How many good bags of bell pepper?"], ["two", "", { thaibasil: 2, cilantro: 4, bellpepper: 2 }]]);
  kitchen("prepared", [["2 bags of chicken thigh marinating", "Marinated chicken is counted later, so I left it out.", {}]]);
  kitchen("other people", [["tofu 7", ""], ["hey table 12 needs two waters", ""], ["order 5 more tofu", ""], ["Behind! Can you grab 2 cilantro", "", { tofu: 7 }], ["86 the pork", "Ground pork is zero.", { tofu: 7, groundpork: 0 }]]);
  kitchen("a place is done", [["freezer is done", "In the freezer, I still need ground pork."], ["ground pork 2", ""], ["done with the freezer", ""], ["what's left on the shelf", "I still need vegetable oil, fried shallot and fried garlic."]]);
  {
    const c = kitchen("the rest is zero", [["tofu 7", ""], ["everything else is zero", "I put zero for the other 10. That's everything. Does it all look right?"], ["two more tofu", "Tofu, 9 units in all. Is everything else right?"]]);
    assert.deepEqual([c.counts.tofu, c.counts.cilantro], [9, 0]);
  }
  // Against the last count.
  const c = kitchen("the last count", [["same as yesterday for the oil", "", { vegetableoil: 2 }], ["cilantro 20", "20 bundles of cilantro? Last time it was 4. Is that right?"], ["yes", "OK."], ["tofu 1", ""]], { vegetableoil: 2, cilantro: 4, tofu: 12 });
  assert.match(callSummary(c).manager, /Big changes since the last count: tofu 12 to 1, cilantro 4 to 20\. Low: tofu 1 \(minimum 20\)\.$/);
  kitchen("no last count", [["oil hasn't changed", "I don't have the last count for vegetable oil. How many units of vegetable oil?"], ["2", "", { vegetableoil: 2 }]]);
}
// Zones, as on the kitchen's own sheet.
{
  type Step = [text: string, say: string, counts?: Record<string, number>];
  const run = (name: string, steps: Step[], chat = false) => {
    const { c, open, says } = setup(COUNT_ITEMS, true);
    open();
    c.call!.chat = chat;
    for (const [t, want, counts] of steps) {
      assert.equal(says(t).say, want, `${name}: ${t}`);
      if (counts) assert.deepEqual({ ...c.counts }, counts, `${name}: ${t}`);
    }
    return { c, says };
  };
  run("zones", [["main 2, fried shallot 8", "", { friedshallot: 8 }], ["main 2 is done", "On Main 2, I still need fried garlic."], ["fried garlic 6", ""], ["Main two is done.", ""], ["main shelf 1 is done", "On Main 1, I still need vegetable oil."], ["what's left in main 1", "I still need vegetable oil."], ["what's left on main shelf 2", "Nothing. Everything has a number."], ["main one, vegetable oil 3", ""], ["that's it for main one", "", { friedshallot: 8, friedgarlic: 6, vegetableoil: 3 }]]);
  run("an empty zone", [["nothing in the freezer", "Put zero for ground pork?", {}], ["yes", "", { groundpork: 0 }], ["the freezer is empty", ""]]);
  run("not empty after all", [["the freezer is empty", "Put zero for ground pork?"], ["no", "OK.", {}], ["there's nothing on main 2", "Put zero for fried shallot and fried garlic?"], ["fried shallot 4", "", { friedshallot: 4 }], ["yes", "", { friedshallot: 4 }]]);
  run("yes, and more", [["nothing in the freezer", "Put zero for ground pork?"], ["yes, tofu 5", "", { groundpork: 0, tofu: 5 }], ["nothing in the fridge", "Put zero for all 6 items?"], ["scratch that", "Took off tofu."]]);
  run("only that zone", [["everything else in the freezer is zero", "I put zero for ground pork.", { groundpork: 0 }], ["nothing else in the fridge", "In the fridge, I still need a few more.", { groundpork: 0 }]]);
  run("any order", [["fridge. tofu 7. cilantro 3. main 1. vegetable oil 2. freezer, ground pork 1", "", { tofu: 7, cilantro: 3, vegetableoil: 2, groundpork: 1 }]]);
  run("all of it", [["everything in the freezer is zero", "Put zero for ground pork?"], ["yeah put zero", "", { groundpork: 0 }], ["we don't have cilantro", "", { groundpork: 0, cilantro: 0 }], ["that is all for the fridge", "In the fridge, I still need a few more."], ["that is all", "I still need a few more. Tell me the rest, in any order."]]);
  run("said once", [["fridge is done, that's all", "I still need a few more. Tell me the rest, in any order."]]);
  // Taking away.
  run("nothing to take it from", [["minus 2 tofu", "How many units of tofu?", {}], ["seven", "", { tofu: 7 }], ["cilantro 2 less than yesterday", "How many bundles of cilantro?", { tofu: 7 }], ["please note ground pork is 3", "", { tofu: 7, groundpork: 3 }], ["we need 2 more minutes", "", { tofu: 7, groundpork: 3 }]]);
  run("cases less some", [["tofu 3 cases minus 8", "", { tofu: 28 }], ["chicken breast 3 cases less 2", "", { tofu: 28, rawchickenbreast: 10 }], ["fried garlic 2 cases, 2 short", "", { tofu: 28, rawchickenbreast: 10, friedgarlic: 22 }], ["3 cases minus 1 fried shallot", "", { tofu: 28, rawchickenbreast: 10, friedgarlic: 22, friedshallot: 35 }]]);
  run("sums", [["tofu 10 minus 2", "", { tofu: 8 }], ["fried shallot =12*3-2", "", { tofu: 8, friedshallot: 34 }], ["thai basil =13/50", "", { tofu: 8, friedshallot: 34, thaibasil: 0.26 }], ["ground pork 4 bags minus 1 bag", "", { tofu: 8, friedshallot: 34, thaibasil: 0.26, groundpork: 3 }]]);
  run("cases and their size", [["tofu 3 cases of 12 minus 2", "", { tofu: 34 }], ["fried garlic 2 cases of 12 plus 3", "", { tofu: 34, friedgarlic: 27 }]]);
  run("still a range, still taken off", [["cilantro 4-5", "Is cilantro 4 or 5?", {}], ["five", "", { cilantro: 5 }], ["take 2 off the cilantro", "Cilantro, 3 bundles in all.", { cilantro: 3 }]] as Step[]);
  // The kitchen's own limits: a normal delivery isn't questioned, a misheard number is.
  {
    const { c, open, says } = setup(COUNT_ITEMS, true);
    c.prev = { tofu: 6 };
    open();
    assert.equal(says("tofu 36").say, "", "a delivery");
    assert.equal(says("thai basil fifteen").say, "15 bags of thai basil? Is that right?");
  }
  // Not today: not zero, and not missing.
  {
    const { c, says } = run("not today", [["cilantro NA", ""], ["tofu and ground pork not applicable", ""], ["bell pepper N.A.", ""], ["we don't carry thai basil", "", {}], ["tofu 4", "", { tofu: 4 }], ["scratch that", "Took off tofu.", {}], ["chicken not today", "Which one, raw chicken breast or raw chicken thigh?"]]);
    assert.deepEqual(Object.keys(c.na!).sort(), ["bellpepper", "cilantro", "groundpork", "thaibasil", "tofu"]);
    assert.equal(says("vegetable oil 1, fried shallot 3, fried garlic 4, green chilli 1, chicken breast 5, chicken thigh 9").say, "That's everything. Does it all look right?", "what isn't here today doesn't hold up the count");
    assert.equal(says("yes").end, true);
    assert.equal(c.state, "counted");
    assert.match(callSummary(c).manager, /Not today: Ground pork, Tofu, Cilantro, Thai basil and Bell pepper\. Low: vegetable oil 1 \(minimum 2\)\./);
    assert.ok(fixCount(c, "cilantro", 3));
    assert.equal(c.na!.cilantro, undefined);
    assert.ok(fixCount(c, "cilantro", NaN, "cilantro", true));
    assert.deepEqual([c.counts.cilantro, c.na!.cilantro, c.state], [undefined, true, "counted"]);
  }
  // Low, only when asked or at the end.
  run("low", [["tofu 16", ""], ["thai green chilli zero", ""], ["what's low?", "Low: tofu 16 (minimum 20), thai green chilli 0 (minimum 0.5)."], ["what's the minimum for tofu?", "The minimum for tofu is 20 units. You said 16 units of tofu."]]);
  // Notes for the manager.
  {
    const { c } = run("notes", [["The kitchen needs cornstarch urgently.", "Noted for your manager."], ["we need water, coke, green peas", "Noted for your manager."], ["Need coconut milk x1", ""], ["tell the manager the fridge is warm", "Noted for your manager."], ["we're out of oyster sauce", "Oyster sauce isn't on the list, so I noted it for your manager."], ["we need more sponges, tofu 5", "Noted for your manager.", { tofu: 5 }], ["I need to check the back", ""], ["we need a hand here", ""], ["table 12 needs two waters", ""], ["can you tell the manager the scale is broken", "Noted for your manager."], ["scratch that", "Took off the note."]]);
    assert.deepEqual(c.notes, ["The kitchen needs cornstarch urgently", "We need water, coke, green peas", "The fridge is warm", "Out of oyster sauce", "We need more sponges"]);
    assert.match(callSummary(c).manager, /Notes: The kitchen needs cornstarch urgently; We need water/);
    assert.deepEqual(run("a typed note", [["Need coconut milk x1", "Noted for your manager."]], true).c.notes, ["Need coconut milk x1"]);
  }
  // Spanish and Thai.
  {
    const { c } = run("es", [["nada en el congelador", "Put zero for ground pork?"], ["sí", "", { groundpork: 0 }], ["el estante principal 2 listo", "On Main 2, I still need fried shallot and fried garlic."], ["necesitamos maicena", "Noted for your manager."], ["cilantro no aplica", ""], ["tofu tres cajas menos ocho", "", { groundpork: 0, tofu: 28 }]]);
    assert.deepEqual([c.notes, Object.keys(c.na!)], [["Necesitamos maicena"], ["cilantro"]]);
    const th = run("th", [["ต้องการแป้งข้าวโพด", "Noted for your manager."], ["ผักชีไม่ต้องนับ", ""], ["ชั้น 2 เสร็จแล้ว", "On Main 2, I still need fried shallot and fried garlic."]]).c;
    assert.deepEqual([th.notes, Object.keys(th.na!)], [["ต้องการแป้งข้าวโพด"], ["cilantro"]]);
  }
  for (const l of ["On Main 2, I still need fried garlic.", "Put zero for ground pork?", "Put zero for all 6 items?", "Noted for your manager.", "Oyster sauce isn't on the list, so I noted it for your manager.", "Took off the note.", "Low: tofu 16 (minimum 20).", "Nothing is low so far.", "The minimum for tofu is 20 units.", "Vegetable oil is on Main 1.", "Which one, raw chicken breast or raw chicken thigh?"])
    for (const lang of ["es", "th"] as const) assert.ok(inLanguage(l, lang) !== l && !/\b(?:still|zero|manager|minimum|items|the|or)\b/.test(inLanguage(l, lang)), `${lang}: ${inLanguage(l, lang)}`);
}
// Spanish and Thai, and back.
{
  const { c, open, says } = setup(COUNT_ITEMS, true);
  open();
  says("tofu siete, cilantro tres manojos y media bolsa de albahaca");
  assert.deepEqual([c.counts, c.call!.lang], [{ tofu: 7, cilantro: 3, thaibasil: 0.5 }, "es"]);
  assert.equal(says("dos más de tofu").say, "Tofu, 9 units in all.");
  assert.equal(says("¿cuánto pesa la bolsa de cerdo?").say, "One bag of ground pork is 10 lb.");
  says("หมูสับสองถุงครึ่ง ไม่มีน้ำมันพืช");
  assert.deepEqual([c.counts.groundpork, c.counts.vegetableoil, c.call!.lang], [2.5, 0, "th"]);
  assert.equal(says("ผักชีอยู่ที่ไหน").say, "Cilantro is in the refrigerator.");
  says("bell pepper two bags");
  assert.deepEqual([c.counts.bellpepper, c.call!.lang], [2, "en"]);
  assert.equal(inLanguage("Tofu is 3 units already. Add 2, or change it to 2?", "es"), "Ya tengo tofu: 3 unidades. ¿Sumo 2 o lo cambio a 2?");
  assert.equal(inLanguage("Here’s your count. If it looks right, can I share it with Marcus?", "es"), "Este es tu conteo. Si está bien, ¿lo comparto con Marcus?");
  assert.equal(inLanguage("In the freezer, I still need tofu.", "es"), "En el congelador todavía falta: tofu.");
  assert.equal(inLanguage("Did you say 50 units of tofu?", "es"), "¿Dijiste 50 unidades de tofu?");
  // Every line it says on every count is in both.
  for (const l of ["2 bags of ground pork is 9.07 kilos.", "25 pounds of ground pork is 2.5 bags. Want me to put that down?", "I have tofu at 3 units. Change it to 5?", "Hi Nora. Tell me what you have, in any order.", "Welcome back, Nora. Tell me the rest, in any order.", "Tofu, 5 units in all.", "Took off tofu.", "Which item is that for?", "That's everything. Does it all look right?", "50 bags of thai basil? Is that right?", "How many bags of ground pork?", "About how much thai basil? A quarter, or a half?", "Thanks, Nora. Bye.", "I still need a few more."])
    for (const lang of ["es", "th"] as const) for (const [i, s] of inLanguage(l, lang).split(/(?<=[.?!])\s+/).entries()) assert.notEqual(s, l.split(/(?<=[.?!])\s+/)[i], `${lang}: ${l}`);
}
// Questions are answered, and never taken for a count.
{
  const { c, open, says } = setup(COUNT_ITEMS, true);
  open();
  for (const [q, want] of [
    ["How big is the bag of pork?", "One bag of ground pork is 10 lb."],
    ["how much is one bag of thai basil", "One bag of thai basil is 1 lb."],
    ["Is tofu one pound?", "1 pound of tofu is 1 unit."],
    ["How many units is 300 grams of fried garlic?", "300 grams of fried garlic is 1 unit. Want me to put that down?"],
    ["what is 600g of fried garlic in units", "600 grams of fried garlic is 2 units. Want me to put that down?"],
    ["How many in a case of tofu?", "A case of tofu is 12 units."],
    ["How many bags in a case of chicken breast?", "A case of raw chicken breast is 4 bags."],
    ["how many are two cases of tofu", "2 cases of tofu is 24 units. Want me to put that down?"],
    ["how much is 3 bags of ground pork", "3 bags of ground pork is 30 lb."],
    ["Where is the cilantro?", "Cilantro is in the refrigerator."],
    ["I can't find the vegetable oil", "Vegetable oil is on Main 1. If there's none, say zero."],
    ["how do I count an open bag", "Say half or a quarter for an open one, like half a bag."],
    ["Which outlet is this?", "This is the count for Hyde Park."],
    ["What did I say for tofu?", "Not yet. How many units of tofu?"],
    ["Can you hear me?", "Yes, I'm listening."],
    ["what's left?", "I still need a few more."],
    ["How big is the bag of beans?", "I don't have beans on today's list."],
    ["how big is the bag", "Which item? Say its name and I'll tell you the size."],
    ["how do I say half", "Say half or a quarter for an open one, like half a bag."],
    ["where's the chicken", "Raw chicken breast and raw chicken thigh are in the refrigerator."],
  ]) {
    const r = says(q);
    assert.deepEqual([r.say, r.ask], [want, undefined], q);
    c.call!.asking = undefined;
  }
  assert.deepEqual(c.counts, {}, "no question became a number");
  // Something the list doesn't cover goes to the AI, and the count carries on.
  for (const q of ["How long does cilantro keep in the fridge?", "Why do we count every day?", "Should I count the marinated chicken?"]) assert.ok(says(q).ask, q);
  // A count and a question together.
  assert.equal(says("Tofu seven. How big is a bag of bell pepper?").say, "One bag of bell pepper is 5 lb.");
  assert.equal(c.counts.tofu, 7);
  assert.equal(says("three").say, "", "the number after a question is for what they asked about");
  assert.equal(c.counts.bellpepper, 3);
  assert.equal(says("What did I say for tofu?").say, "You said 7 units of tofu.");
  // The live voice answers by itself, so there's only one answer.
  assert.deepEqual(countCallTurn(c, "How big is a bag of pork?", start, true), { say: "", end: false });
  assert.deepEqual(countCallTurn(c, "Ground pork four. How big is a bag of pork?", start, true), { say: "", end: false });
  assert.equal(c.counts.groundpork, 4);
  for (const [t, counts] of [["Can you change tofu to 5?", "Can you change tofu to 5?"], ["what about tofu 5", "what about tofu 5"], ["if I have 300 grams of garlic, how many units is that", ""], ["whole milk six?", "whole milk six?"]]) assert.equal(splitQuestions(t).counts, counts, t);
}
// The numbers on the phone while they're still talking are the ones the server saves.
{
  assert.deepEqual(countsIn("tofu seven, cilantro thr", COUNT_ITEMS), { tofu: 7 });
  assert.deepEqual(countsIn("300 g", COUNT_ITEMS, "friedgarlic"), { friedgarlic: 1 });
  // A pause after each name: the commas land between a name and its number.
  assert.deepEqual(countsIn("cilantro, 6 bundles tofu, 12", COUNT_ITEMS), { cilantro: 6, tofu: 12 });
  assert.deepEqual(countsIn("chicken breast, 6 bags chicken thigh, 10 bags", COUNT_ITEMS), { rawchickenbreast: 6, rawchickenthigh: 10 });
  assert.deepEqual(countsIn("tofu, 6 bags of ground pork, 3", COUNT_ITEMS), { groundpork: 6 });
  assert.deepEqual(countsIn("how many units is 300 g of fried garlic", COUNT_ITEMS), {});
  assert.deepEqual([digits("a thousand grams"), digits("one thousand two hundred")], ["1000 grams", "1200"]);
}
// Cases and singles, wherever the name is; a number for another item isn't loose singles.
{
  const read = (t: string) => readSpoken(t, all18).said.map((s) => `${s.item.name} ${s.qty}${s.unit && ` ${s.unit}`}${s.loose ? ` +${s.loose}` : ""}`).join(" | ");
  for (const [t, want] of [
    ["tofu 4 cases plus 7", "Tofu 4 cases +7"],
    ["four cases of tofu and seven loose", "Tofu 4 cases +7"],
    ["4 cases and 7 tofu", "Tofu 4 cases +7"],
    ["tofu 4 cases of 12, plus 7", "Tofu 55"],
    ["2 cases of tofu and 4 cilantro", "Tofu 2 cases | Cilantro 4"],
    ["tofu 2 cases and 4 cilantro", "Tofu 2 cases | Cilantro 4"],
    ["chicken breast 2 cases and 1 bag, chicken thigh 1 case", "Raw chicken breast 2 cases +1 | Raw chicken thigh 1 case"],
    ["thai basil 0.5, thai green chillies 2 and a half bags", "Thai basil 0.5 | Thai green chilli 2.5 bags"],
    ["fried garlic 3 fried shallots 5", "Fried garlic 3 | Fried shallot 5"],
    ["two bunches of cilantro", "Cilantro 2 bunches"],
    ["tofu 3 cases and a half", "Tofu 3.5 cases"],
    ["one second", ""],
  ]) assert.equal(read(t), want, t);
}
// Typed messages still work as before.
void (async () => {
  const { c } = setup();
  const store = { ...emptyStore(), inventory: [c] };
  const out: string[] = [];
  const ctx = { now: start, io: {} } as unknown as Ctx;
  const type = (t: string) => inventorySays(store, "Nora Kim", t, ctx, { reply: async (h) => void out.push(h) });
  await type("whole milk 2 cases, oat milk 4, avocados 150");
  assert.match(out[0], /✏️ Whole milk 8 gallons \(2 cases\)/);
  assert.match(out[0], /⚠️ Avocados 150\? Usually up to 60\. Send the right number, or say “keep avocados 150”\./);
  await type("keep avocados 150, oat milk 5, matcha 3 gallons");
  assert.match(out[1], /✏️ Updated: Oat milk 5 cartons/);
  assert.match(out[1], /❓ Matcha: you said 3 gallons\. How many tins\?/);
  assert.equal(c.counts.avocados, 150);
  // Numbers set by hand on the phone.
{
  const { c, open, says, at } = setup();
  open();
  says("one hundred and fifty avocados, whole milk 6");
  assert.equal(fixCount(c, "avocados", 15)?.say.startsWith("Changed it."), true);
  assert.equal(c.pending.avocados, undefined);
  assert.equal(c.call!.was!.avocados, 150);
  assert.equal(c.call!.said!.wholemilk, "one hundred and fifty avocados, whole milk 6");
  // It was oat milk all along: whole milk has to be counted again.
  fixCount(c, "wholemilk", 6, "oatmilk");
  assert.deepEqual([c.counts.wholemilk, c.counts.oatmilk], [undefined, 6]);
  for (const bad of [NaN, -1, Infinity, 1e9]) assert.equal(fixCount(c, "oatmilk", bad), null);
  assert.equal(fixCount(c, "nothing", 3), null);
  endCall(c, at());
  assert.equal(state(c), "asked");
}

// A count started before the whole list could be said: no question for each item when it's picked up again.
{
  const { c, says } = setup();
  startCall(c, new Date());
  assert.match(c.call!.asking ?? "", /./, "the old way asks for one item");
  listFromNow(c);
  assert.equal(says("give me the list").say, "");
  assert.equal(says("whole milk 6").say, "");
  assert.equal(c.counts.wholemilk, 6);
}

// The list changed since it was saved.
{
  const { c, open, says } = setup(all18, true);
  open();
  says("whole milk 6, tofu 7, matcha");
  toTodaysList(c, COUNT_ITEMS);
  assert.deepEqual([c.counts, c.call!.asking, c.items.length], [{ tofu: 7 }, undefined, 11]);
}

// The count on the phone is sealed: an edited, borrowed or old one is refused.
{
  const kept = seal("count", { n: 6 }, 1000);
  assert.deepEqual(unseal("count", kept), { n: 6 });
  assert.equal(unseal("line", kept), null);
  assert.equal(unseal("count", kept.slice(0, -2) + "xx"), null);
  assert.equal(unseal("count", `x${kept}`), null);
  assert.equal(unseal("count", seal("count", { n: 6 }, -1)), null);
  assert.equal(unseal("count", ""), null);
}

// Every way of writing a weight, and fractions typed with a slash.
for (const [line, key, want] of [
  ["ground pork 10 lbs", "groundpork", 1], ["ground pork 25lbs", "groundpork", 2.5], ["fried shallot 2 kgs", "friedshallot", 2], ["fried garlic 300 gm", "friedgarlic", 1], ["fried garlic 600gms", "friedgarlic", 2],
  ["vegetable oil 280 oz", "vegetableoil", 0.5], ["vegetable oil 280 fl oz", "vegetableoil", 0.48], ["vegetable oil 280 fluid ounces", "vegetableoil", 0.48], ["vegetable oil 35 pounds", "vegetableoil", 1], ["vegetable oil 2 gallons", "vegetableoil", 0.44], ["ground pork 10#", "groundpork", 1], ["tofu 3 bags", "tofu", 3], ["tofu 2 packs", "tofu", 2], ["fried garlic 2 jars", "friedgarlic", 2], ["tofu 1/3", "tofu", 0.33], ["tofu 2 1/3", "tofu", 2.33], ["tofu 2/3", "tofu", 0.67], ["bell pepper 2 1/2 bags", "bellpepper", 2.5],
  ["thai basil 2 grams", "thaibasil", 0.01], ["thai basil 0 grams", "thaibasil", 0], ["raw chicken thigh 2 cases and 5 lbs", "rawchickenthigh", 8.5],
] as const) {
  const { c } = setup(COUNT_ITEMS, true);
  startCall(c, start, true);
  countCallTurn(c, line, start);
  assert.equal(c.counts[key], want, line);
}

// Converting, whichever way round they ask. An amount of theirs is offered, and a yes writes it down.
{
  const convert = (asked: string, want: string, then?: [string, Record<string, number>]) => {
    const { c } = setup(COUNT_ITEMS, true);
    startCall(c, start, true);
    assert.equal(countCallTurn(c, asked, start).say, want, asked);
    assert.deepEqual(c.counts, {}, `${asked}: nothing is written down for asking`);
    if (then) assert.deepEqual((countCallTurn(c, then[0], start), c.counts), then[1], `${asked} ${then[0]}`);
  };
  convert("how many kilos is a bag of pork?", "1 bag of ground pork is 4.54 kilos.");
  convert("how many pounds is 2 bags of pork?", "2 bags of ground pork is 20 pounds.");
  convert("convert 3 bags of pork to kilos", "3 bags of ground pork is 13.61 kilos.");
  convert("can you convert 500 grams to kg", "500 grams is 0.5 kilos.");
  convert("how many pounds is 5 kilos?", "5 kilos is 11.02 pounds.");
  convert("how many grams are in a kilo?", "1 kilo is 1000 grams.");
  convert("how many cases is 30 tofu?", "30 units of tofu is 2.5 cases.");
  convert("how many units is 2 cases of tofu?", "2 cases of tofu is 24 units. Want me to put that down?", ["yes please", { tofu: 24 }]);
  convert("if I have 600 grams of garlic how many units is that?", "600 grams of fried garlic is 2 units. Want me to put that down?", ["ok put that down", { friedgarlic: 2 }]);
  convert("how many bags is 25 pounds of pork?", "25 pounds of ground pork is 2.5 bags. Want me to put that down?", ["no", {}]);
}
// A pause in the middle of an amount: read as one.
for (const [parts, want] of [
  [["fried garlic three hundred", "grams"], { friedgarlic: 1 }], [["ten", "pounds of ground pork"], { groundpork: 1 }], [["ground pork ten", "pounds"], { groundpork: 1 }], [["fried garlic", "three", "hundred grams"], { friedgarlic: 1 }],
  [["bell pepper two", "and a half"], { bellpepper: 2.5 }], [["tofu two", "cases"], { tofu: 24 }], [["tofu 3", "bags of basil 2"], { tofu: 3, thaibasil: 2 }], [["tofu 3", "bundles of cilantro"], { tofu: 3 }],
] as [string[], Record<string, number>][]) {
  const { c } = setup(COUNT_ITEMS, true);
  startCall(c, start, true);
  for (const p of parts) countCallTurn(c, p, start);
  assert.deepEqual([c.counts, c.pending], [want, {}], parts.join(" … "));
}
// Stop is stop. "That's all" still names what's missing first.
for (const t of ["stop", "please stop", "Stop!", "stop the call", "KoreFi stop", "can you stop", "I want to stop now", "end the call", "hang up please", "okay stop stop stop", "bye", "stop it", "หยุด"]) assert.equal(stopIn(t)?.is, "end", t);
for (const t of ["para", "basta ya", "cuelga por favor"]) assert.equal(stopIn(t, "es")?.is, "end", t);
for (const t of ["stop talking", "be quiet", "shush", "please stop talking", "KoreFi, be quiet please"]) assert.equal(stopIn(t)?.is, "hush", t);
for (const t of ["tofu 3", "that's all", "we should stop by the store", "don't stop", "the bus stop", "tofu para 3", "stop using the old tofu", "finish"]) assert.equal(stopIn(t), null, t);
{
  const { c } = setup(COUNT_ITEMS, true);
  startCall(c, start, true);
  assert.ok(countCallTurn(c, "tofu 3 and stop", start).end);
  assert.deepEqual(c.counts, { tofu: 3 });
}
// The live voice's own words and the screen: an item with no number gets it, and a different number is asked about.
{
  const { c } = setup(COUNT_ITEMS, true);
  startCall(c, start, true);
  countCallTurn(c, "tofu 3", start, true);
  const own = (t: string) => voiceSaid(c, t, start).say;
  for (const t of ["One bag of ground pork is 10 pounds.", "Is that five tofu?", "Cilantro is kept in the fridge.", "Tofu, three units.", "How many bags of pork?"]) assert.equal(own(t), "", t);
  assert.deepEqual(c.counts, { tofu: 3 });
  assert.equal(own("Got it, two bags of ground pork."), "");
  assert.deepEqual(c.counts, { tofu: 3, groundpork: 2 });
  assert.equal(own("I've got tofu at five units."), "I have tofu at 3 units. Change it to 5?");
  assert.equal(countCallTurn(c, "yes", start, true).say, "Changed tofu to 5 units.");
  assert.equal(c.counts.tofu, 5);
  countCallTurn(c, "how many units is 600 grams of garlic?", start, true);
  own("That's 2 units of fried garlic.");
  assert.ok(!("friedgarlic" in c.counts), "an answer isn't a count");
  countCallTurn(c, "yes, put that down", start, true);
  assert.equal((c.counts as Record<string, number>).friedgarlic, 2);
}

// A name with no number: there's a question for it, until the number comes.
{
  const { c } = setup(COUNT_ITEMS, true);
  startCall(c, start, true);
  assert.equal(numberFor(c), "");
  countCallTurn(c, "both match", start);
  assert.equal(numberFor(c), "", "not an item");
  assert.equal(countCallTurn(c, "vegetable oil", start).say, "");
  assert.equal(numberFor(c), "How many units of vegetable oil?");
  countCallTurn(c, "vegetable oil chicken thighs", start);
  assert.match(numberFor(c), /^How many /);
  countCallTurn(c, "chicken thigh", start);
  assert.equal(numberFor(c), "How many bags of raw chicken thigh?");
  countCallTurn(c, "10", start);
  assert.deepEqual([c.counts, numberFor(c)], [{ rawchickenthigh: 10 }, ""]);
  countCallTurn(c, "tofu 3, cilantro", start);
  assert.equal(numberFor(c), "How many bundles of cilantro?");
}

console.log("✓ count by call");
})();

// Checks the stock count by talking (lib/moncafe/server/countCall): what's heard, what's said back, and the summaries.
// Nothing is sent or saved. Run: npx tsx scripts/moncafe-count-call-test.ts   (add "show" to print the calls)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spokenLines, VOICES } from "../src/lib/moncafe/countVoices";
import { stockItemsOf } from "../src/lib/moncafe/inventory";
import { emptyStore, type Ctx } from "../src/lib/moncafe/server/cover";
import { callSummary, countCallTurn, digits, endCall, fixCount, readSpoken, startCall } from "../src/lib/moncafe/server/countCall";
import { inventorySays, type StockCount } from "../src/lib/moncafe/server/inventory";
import { STARTER } from "../src/lib/moncafe/server/knowledge";
import { localDay } from "../src/lib/moncafe/server/phrases";
import { seal, unseal } from "../src/lib/moncafe/server/seal";

const show = process.argv.includes("show");
const items = stockItemsOf(STARTER);
const item = (name: string) => items.find((i) => i.name === name)!;
const start = new Date(2026, 11, 21, 7);
const state = (c: StockCount) => c.state;
const banks = VOICES.map((v) => {
  assert.ok(existsSync(`public/phone/voices/${v.id}.mp3`), v.id);
  return JSON.parse(readFileSync(`public/phone/voices/${v.id}.json`, "utf8")) as Record<string, number[]>;
});
/** Everything KoreFi says has a recording, in every voice. */
const recorded = (say: string) => {
  for (const l of spokenLines(say)) for (const b of banks) assert.ok(b[l], `no recording of "${l}" (from "${say}")`);
  return say;
};
const setup = () => {
  const c: StockCount = { id: "1", outlet: "Hyde Park", date: localDay(start), person: "Nora Kim", chat: "owner", state: "asked", items, counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0 };
  let now = start.getTime();
  const log = (who: string, t: string) => show && console.log(`${who}: ${t}`);
  const open = () => {
    const t = startCall(c, new Date(now));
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
  assert.equal(open(), "Hi Nora. Let's count Hyde Park. How many gallons of whole milk?");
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
  assert.match(says("four gallons").say, /^I can't turn 4 gallons into bags\. How many bags/);
  assert.equal(says("five sugar").say, "Sugar isn't on the list. How many bags of espresso beans?");
  says("three, matcha one, butter croissants ten, almond croissants five, avocados ten");
  assert.equal(c.call!.asking, "oatmilk", "skipped items come back at the end");
  const r = says("finish");
  assert.equal(r.say, "OK, I've saved 6 of 7. Send me oat milk when you can. Bye.");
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
  assert.equal(open(), "Welcome back, Nora. 2 of 7 done. How many bags of espresso beans?");
  says("three");
  says("one");
  says("ten");
  says("five");
  says("ten");
  assert.equal(state(c), "asked");
  endCall(c, at());
  assert.equal(state(c), "counted");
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

console.log("✓ count by call");
})();

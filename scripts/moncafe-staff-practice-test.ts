// Checks the staff phone app's practice day (lib/moncafe/staffPractice): what's asked, what's answered, and what changes.
// Nothing is sent or saved. Run: npx tsx scripts/moncafe-staff-practice-test.ts   (add "show" to print the chats)
import assert from "node:assert/strict";
import type { CountCallReply } from "../src/lib/moncafe/countCall";
import { act, countRows, due, hoursText, moment, newDay, nextShift, openAsk, shifts, tick, unread, weekOf, type Action, type ChatId, type MomentId, type StaffState } from "../src/lib/moncafe/staffPractice";

const show = process.argv.includes("show");
const MON = new Date(2026, 11, 21, 7);
function phone(start = MON) {
  let now = start.getTime();
  let s: StaffState = newDay("Nora Kim", "Hyde Park", start);
  let effect: ReturnType<typeof act>["effect"];
  const run = (a: Action) => {
    now += 30_000;
    ({ state: s, effect } = act(s, a, new Date(now)));
    return effect;
  };
  const p = {
    get s() { return s; },
    get effect() { return effect; },
    /** Lets seconds pass. */
    wait: (sec = 2) => void (s = tick(s, (now += sec * 1000))),
    moment: (id: Exclude<MomentId, "call">) => {
      const r = moment(s, id, new Date((now += 1000)));
      s = r.state;
      return r.alert;
    },
    run,
    type: (chat: ChatId, text: string) => (run({ do: "text", chat, text }), p.wait(), p.last(chat)),
    tap: (chat: ChatId, label: string) => {
      const m = openAsk(s, chat);
      const c = m?.choices?.find((x) => x.label === label);
      assert.ok(m && c, `no “${label}” in ${chat}: ${m?.choices?.map((x) => x.label).join(" / ")}`);
      run({ do: "tap", chat, msg: m.id, choice: c.id });
      p.wait();
      return p.last(chat);
    },
    last: (chat: ChatId) => s.chats[chat].at(-1)!.text ?? "",
  };
  return p;
}
const done = (name: string, p: ReturnType<typeof phone>) => {
  console.log(`✓ ${name}`);
  if (show) for (const [c, ms] of Object.entries(p.s.chats)) for (const m of ms) console.log(`   ${c} ${m.who}: ${m.text ?? (m.voice ? "(voice note)" : m.call ? "(call)" : "(photo)")}${m.choices ? ` [${m.choices.map((x) => x.label).join(" / ")}] → ${m.picked ?? "?"}` : ""}`);
};

{
  const p = phone();
  assert.equal(p.s.day, "new");
  assert.equal(hoursText(p.s.today), "6:30 AM–2 PM");
  assert.equal(hoursText(p.s.next), "2–7 PM");
  assert.equal(weekOf(p.s.week[0].date), "Dec 28–Jan 3");
  assert.equal(p.type("shifts", "When is my first shift?"), "Your first shift is today, 6:30 AM–2 PM.");
  assert.match(p.type("shifts", "How do I open the shop?"), /1\. Switch on the machine/);
  assert.match(p.type("shifts", "What if I’m sick or late?"), /Tell me here as soon as you know/);
  p.run({ do: "text", chat: "shifts", text: "How do we make a matcha latte?" });
  assert.deepEqual(p.effect, { do: "guide", chat: "shifts", text: "How do we make a matcha latte?" });
  done("First day: questions", p);
}
{
  const p = phone();
  assert.match(p.moment("week").body, /4 shifts, starting Monday/);
  assert.equal(due(p.s)?.id, "week");
  assert.equal(unread(p.s, "shifts"), 2);
  assert.match(p.tap("shifts", "Yes, all 4"), /You’re on for all 4/);
  assert.ok(p.s.week.every((x) => x.state === "on"));
  assert.equal(due(p.s), undefined);
  done("Next week: yes", p);
}
{
  const p = phone();
  p.moment("week");
  assert.equal(p.type("shifts", "I can’t do Saturday"), "No problem. I’ve told Marcus and I’m finding cover. Could you do one of these instead?");
  assert.deepEqual(openAsk(p.s, "shifts")!.choices!.map((c) => c.label), ["Wednesday, 6:30 AM–2 PM", "Sunday, 7 AM–2 PM", "Not next week"]);
  assert.equal(p.tap("shifts", "Not next week"), "That’s fine. Finn is working Saturday, so you’re all set.");
  p.wait(15);
  assert.equal(p.last("team"), "Thanks Finn, it’s yours. Marcus can see it too.");
  assert.deepEqual(p.s.week.map((x) => x.state), ["on", "on", "on", "covered"]);
  done("Next week: not Saturday", p);
}
{
  const p = phone();
  p.moment("week");
  p.tap("shifts", "I can’t work them all");
  p.tap("shifts", "Tuesday, 2–7 PM");
  assert.match(p.tap("shifts", "Wednesday, 6:30 AM–2 PM"), /Thank you, Nora. You’re on Wednesday/);
  p.wait(15);
  assert.equal(p.last("shifts"), "Finn is working Tuesday, so you’re all set.");
  assert.equal(p.s.week.filter((x) => x.state === "on").length, 4);
  // Asked to cover on a day they're free, not the one they just took.
  p.moment("cover");
  const day = JSON.parse(openAsk(p.s, "shifts")!.about!).date;
  assert.equal(shifts(p.s).filter((x) => x.date === day).length, 0);
  assert.equal(p.type("shifts", "yes I can"), "Thank you, Nora. It’s yours, and I’ve told Marcus.");
  assert.ok(shifts(p.s).some((x) => x.date === day && x.state === "on"));
  done("Swap a day, then cover one", p);
}
{
  const p = phone();
  p.moment("week");
  p.tap("shifts", "I can’t work them all");
  p.tap("shifts", "None of them");
  p.wait(15);
  assert.ok(p.s.week.every((x) => x.state === "covered"));
  assert.equal(p.last("shifts"), "All 4 are covered now, so you’re all set.");
  done("Next week: none", p);
}
{
  const p = phone();
  p.moment("checklist");
  assert.match(p.type("shifts", "I’m running late"), /starts at 6:30 AM. When will you be in/);
  assert.deepEqual(openAsk(p.s, "shifts")!.choices!.map((c) => c.label), ["6:45 AM", "7 AM", "Later than that"]);
  assert.equal(p.tap("shifts", "6:45 AM"), "Got it. I’ve told Marcus. See you at 6:45.");
  p.type("shifts", "running a bit late");
  p.tap("shifts", "Later than that");
  assert.equal(p.type("shifts", "about 8:15"), "Got it. I’ve told Marcus. See you at 8:15.");
  const list = p.s.chats.shifts.find((m) => m.tasks)!;
  for (let i = 0; i < 5; i++) p.run({ do: "task", msg: list.id, task: i });
  assert.equal(p.tap("shifts", "All done"), "3 aren’t ticked yet. Are they done too?");
  p.tap("shifts", "Not yet");
  for (let i = 5; i < 8; i++) p.run({ do: "task", msg: list.id, task: i });
  assert.match(p.tap("shifts", "All done"), /ready to open/);
  assert.equal(due(p.s), undefined);
  done("Late, and the opening checklist", p);
}
{
  const p = phone();
  assert.equal(p.type("shifts", "Can I have Friday, January 8 off?"), "You don’t have a shift that day yet. Shall I ask Marcus?");
  assert.match(p.tap("shifts", "Yes, ask Marcus"), /I’ve asked/);
  p.wait(10);
  assert.equal(p.last("shifts"), "Marcus said yes. You’re off on Friday, January 8.");
  p.type("shifts", "Can I have a day off?");
  assert.match(p.type("shifts", "tomorrow"), /You’re on 2–7 PM that day/);
  p.tap("shifts", "Change the day");
  assert.match(p.type("shifts", "today"), /has to be a day after today/);
  done("A day off", p);
}
{
  const p = phone();
  p.moment("count");
  assert.match(p.type("shifts", "I’m sick today"), /Sorry to hear that, Nora/);
  p.wait(15);
  assert.equal(p.s.day, "sick");
  assert.equal(p.s.today.state, "covered");
  assert.match(p.type("shifts", "I can’t work Friday"), /don’t have a shift on Friday/);
  assert.equal(p.type("shifts", "I can’t come in"), "Which day can’t you do?");
  assert.match(p.type("shifts", "tomorrow"), /finding cover/);
  done("Sick", p);
}
{
  const p = phone();
  p.moment("team");
  p.wait(25);
  assert.equal(p.last("team"), "Thanks Finn, it’s yours. Marcus can see it too.");
  p.moment("team");
  assert.match(p.type("team", "I’ll take it"), /Thanks Nora, it’s yours/);
  const n = p.s.chats.team.length;
  p.wait(60);
  assert.equal(p.s.chats.team.length, n, "Finn doesn't answer once it's taken");
  done("The team chat", p);
}
{
  const p = phone();
  p.moment("delivery");
  p.run({ do: "photo", chat: "deliveries", src: "x" });
  p.run({ do: "photo-read", seen: { milk: 3, oat: 4 } });
  p.wait();
  assert.equal(p.last("deliveries"), "I can see 3 gallons of whole milk, but we ordered 4. Is one missing?");
  assert.equal(p.tap("deliveries", "Yes, 1 is missing"), "Thanks, Nora. I’ve told Marcus.");
  assert.equal(p.s.tasks[0].note, "Whole milk was short. Marcus knows");
  p.moment("delivery");
  p.tap("deliveries", "Something’s missing");
  p.tap("deliveries", "Oat milk");
  p.type("deliveries", "2");
  assert.equal(p.s.tasks[0].note, "Oat milk was short. Marcus knows");
  p.moment("delivery");
  p.run({ do: "photo-read", seen: null });
  p.wait();
  assert.equal(p.tap("deliveries", "It’s all here"), "Thanks, Nora. I’ve told Marcus.");
  p.moment("buy");
  p.tap("deliveries", "Yes, I’ll get it");
  assert.equal(p.type("deliveries", "It’s on the shelf"), "Great. I’ve told Marcus.");
  assert.equal(due(p.s), undefined);
  p.run({ do: "photo", chat: "shifts", src: "x" });
  p.wait();
  assert.match(p.last("shifts"), /no delivery to check/);
  done("Deliveries", p);
}
{
  const p = phone();
  const item = (name: string, count: number | null, odd: number | null = null) => ({ key: name, name, unit: "", units: "", pack: 1, group: "", count, at: 0, size: "", place: "", odd, said: "", was: null });
  const say = (r: Partial<CountCallReply>, call = false) => (p.run({ do: "counted", call, reply: { state: "", heard: "", answer: "", sig: "", end: false, checking: false, listing: false, rest: false, asking: "", loose: false, done: false, outlet: "Hyde Park", person: "Nora Kim", items: [], summary: null, ...r } }), p.wait(), p.last("stock"));
  p.moment("count");
  p.run({ do: "text", chat: "stock", text: "20 butter croissants" });
  assert.deepEqual(p.effect, { do: "count", text: "20 butter croissants" });
  assert.equal(say({ answer: "400 avocados? You usually have up to 60. Is that right?", items: [item("Avocados", null, 400)] }), "Did you say 400 avocados? You usually have up to 60.");
  p.run({ do: "text", chat: "stock", text: "No, 15" });
  assert.deepEqual(p.effect, { do: "count", text: "No, 15" });
  const all = [item("Avocados", 15)];
  assert.equal(say({ done: true, checking: true, items: all }), "Here’s what I heard. All correct?");
  assert.deepEqual(countRows(all), [{ item: "Avocados", value: "15" }]);
  p.tap("stock", "Change something");
  assert.deepEqual(p.effect, { do: "see-count" });
  assert.ok(openAsk(p.s, "stock"), "still waiting to be sent");
  p.tap("stock", "Yes, send it to Marcus");
  assert.deepEqual(p.effect, { do: "count", text: "Yes" });
  assert.equal(say({ done: true, end: true, items: all }), "Sent. Thanks, Nora.");
  assert.equal(due(p.s), undefined);
  assert.equal(say({ done: true, items: all }, true), "That’s all 1 items. Shall I send the count to Marcus?");
  // The list in any order: what was heard, how far, and never the next item.
  const list = (names: string[]) => names.map((x) => item(x, null));
  const long = [{ ...item("Tofu", 55), said: "tofu 55" }, ...list(["Matcha", "Oat milk", "Cilantro", "Avocados", "Thai basil"])];
  assert.equal(say({ listing: true, heard: "tofu 55", items: long }), "Got it. 1 of 6 counted. Send me the rest in any order.");
  assert.deepEqual(p.s.chats.stock.at(-1)!.rows, [{ item: "Tofu", value: "55" }]);
  assert.equal(say({ listing: true, heard: "tofu 55", items: long.slice(0, 3) }), "Got it. 1 of 3 counted. Still to count: matcha and oat milk.");
  assert.equal(say({ listing: true, heard: "matcha", asking: "Matcha", items: long }), "How many matcha?");
  assert.equal(say({ listing: true, heard: "hello", items: long }), "I didn’t find a count in that. Send the item and how many, like “tofu 7”.");
  assert.equal(say({ listing: true, heard: "3", loose: true, answer: "Which item is that for?", items: long }), "Which item is that for?");
  assert.equal(say({ listing: true, rest: true, heard: "that's all", answer: "I still need 5 more. Tell me the rest, in any order.", items: long }), "Still to count: matcha, oat milk, cilantro, avocados and thai basil.");
  {
    const item = (name: string, count: number | null) => ({ key: name, name, unit: "", units: "", pack: 1, group: "", count, at: -1, size: "", place: "", odd: null, said: "", was: null });
    const text = say({ listing: true, heard: "Give me the list", items: [item("Tofu", 5), item("Matcha", null)] });
    assert.equal(text, "Here’s the list. 1 of 2 counted. Send me the rest in any order.");
    assert.deepEqual(p.s.chats.stock.at(-1)!.rows, [{ item: "Matcha", value: "Not counted" }, { item: "Tofu", value: "5" }]);
    say({ listing: true, rest: true, answer: "I still need matcha.", items: [item("Tofu", 5), item("Matcha", null)] });
  }
  p.tap("stock", "Finish without the rest");
  assert.deepEqual(p.effect, { do: "count", text: "That’s all" });
  assert.equal(say({ end: true, heard: "That’s all", items: long }), "I’ve saved 1 of 6. Send me the rest when you can.");
  done("The stock count", p);
}
{
  const p = phone();
  p.moment("count");
  p.moment("end");
  assert.equal(p.last("shifts"), "That’s it for today, Nora. Your next shift is tomorrow.");
  const n = p.s.chats.shifts.length;
  p.type("shifts", "Thanks, see you tomorrow");
  assert.equal(p.s.chats.shifts.length, n + 1, "no answer to a thank you");
  done("End of the day", p);
}
// On a Monday, next week's Monday isn't today.
for (const [said, today] of [["I can’t do Monday", "on"], ["I can’t do Monday, December 28", "on"], ["I can’t work today", "finding"]] as const) {
  const p = phone(new Date(2026, 11, 21, 9));
  p.moment("week");
  p.tap("shifts", "Yes, all 4");
  p.type("shifts", said);
  assert.equal(p.s.today.state === "on" ? "on" : "finding", today, said);
  assert.equal(p.s.week[0].state === "on", today !== "on", said);
}
// Any day of the week: no shift twice on one day, and everything can be started.
for (let d = 0; d < 7; d++) {
  const p = phone(new Date(2026, 11, 21 + d, 15));
  for (const id of ["week", "checklist", "count", "delivery", "buy", "cover", "team", "end"] as const) {
    p.moment(id);
    if (id === "cover") p.tap("shifts", "Yes, I can");
    if (id === "team") p.tap("team", "I’ll take it");
  }
  const days = shifts(p.s).map((x) => x.date);
  assert.equal(new Set(days).size, days.length, `${d}: ${days}`);
  assert.ok(nextShift(p.s).date > p.s.date);
}
console.log("✓ Every day of the week");

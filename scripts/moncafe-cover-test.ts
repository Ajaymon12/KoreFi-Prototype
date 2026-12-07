// Checks the Schedule agent's invites, cover, swaps, days off, reminders and clock-ins (lib/moncafe/server/cover) with a
// fake Telegram: nothing is sent or saved.
// Run: npx tsx --env-file=.env.local scripts/moncafe-cover-test.ts   (add "show" to print the messages)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_STAFF } from "../src/lib/moncafe/demoStaff";
import { workedHours } from "../src/lib/moncafe/server/clockins";
import { askedFor, askTimeOff, candidates, chooseCover, clockReport, coverOptions, decideDayOff, decideTrade, emptyStore, inviteStaff, markOut, runJob, saveWeek, sickCall, staffSays, staffTake, staffTap, swapShift, takeShift, type Ctx, type Store } from "../src/lib/moncafe/server/cover";
import { getKnowledge } from "../src/lib/moncafe/server/knowledge";
import { parseManager, parseStaff } from "../src/lib/moncafe/server/phrases";
import { startOf } from "../src/lib/moncafe/server/clockins";
import { buildSchedule, canWork, hoursOf, parseHistory, parseStaff as parseStaffSheet, reliability } from "../src/lib/moncafe/server/schedule";

const show = process.argv.includes("show");
const csv = (f: string) => {
  const [head, ...body] = readFileSync(`exports/moncafe/${f}`, "utf8").trim().split("\n").map((l) => l.split(","));
  return body.map((r) => Object.fromEntries(head.map((c, i) => [c, r[i]])));
};

async function main() {
  const staff = csv("moncafe-staff.csv");
  const records = parseHistory(csv("moncafe-past-shifts.csv"));
  const knowledge = await getKnowledge();
  const costs = { food: { mode: "pct", value: 30 }, staff: { mode: "pct", value: 30 } } as const;
  const start = new Date(2026, 11, 4, 12); // a Friday
  const schedule = buildSchedule(staff, knowledge, costs, { week: "next", now: start, records });
  const week = schedule.weekStart;

  const setup = (s = schedule, now = start) => {
    const store: Store = emptyStore();
    saveWeek(store, structuredClone(s));
    const log: string[] = [];
    const say = (to: string) => async (html: string, buttons?: { text: string }[][]) => log.push(`[${to}] ${html}${buttons?.length ? `\n   ${buttons.map((r) => r.map((b) => `[ ${b.text} ]`).join(" ")).join("\n   ")}` : ""}`);
    const ctx: Ctx = {
      knowledge,
      bots: new Map(DEMO_STAFF.map((d) => [d.name, d.id])),
      now,
      chat: "owner",
      chatFor: () => "owner",
      io: { manager: (chat, h, b) => say(chat)(h, b), editManager: async (chat, id, h) => void (await say(`${chat}, edit ${id}`)(h)), group: async (h, b) => void (await say("group")(h, b)), staff: async (p, h) => void (await say(p)(h)) },
    };
    /** Runs everything due within the next `sec` seconds, as the tick would. */
    const wait = async (sec: number) => {
      const until = ctx.now.getTime() + sec * 1000;
      for (;;) {
        const j = store.queue.filter((x) => x.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!j) break;
        store.queue.splice(store.queue.indexOf(j), 1);
        ctx.now = new Date(Math.max(j.at, ctx.now.getTime()));
        await runJob(store, j, ctx);
      }
      ctx.now = new Date(until);
    };
    const of = (name: string) => store.weeks[s.weekStart].shifts.filter((x) => x.person === name);
    return { store, ctx, log, wait, of, last: () => log.at(-1)! };
  };

  // The rules hold for 8 weeks, with busy days and days off.
  let gaps = 0;
  for (let w = 0; w < 8; w++) {
    const s = buildSchedule(staff, knowledge, costs, { week: "next", now: new Date(start.getTime() + w * 7 * 86_400_000), records, timeOff: [{ person: "Omar Hayes", date: "2026-12-10" }] });
    gaps += s.totals.open;
    assert.ok(!s.shifts.some((x) => x.person === "Omar Hayes" && x.date === "2026-12-10"), "a day off is kept");
    for (const p of s.people) {
      const mine = s.shifts.filter((x) => x.person === p.name);
      mine.forEach((x) => assert.ok(canWork(p, x, mine.filter((y) => y !== x), knowledge.limits), `${p.name} ${x.date}`));
      assert.ok(mine.reduce((n, x) => n + hoursOf(x), 0) <= Math.min(40, p.maxHours));
    }
  }
  console.log(`8 weeks: no rules broken, ${gaps} open shifts. Next week's busy and quiet days: ${schedule.busy.length}`);

  // The demo, start to finish.
  {
    const { store, ctx, log, wait, of } = setup();
    assert.equal(await inviteStaff(store, week, ctx), "Invited Nora, Tessa, Leo and Omar.");
    assert.equal(await inviteStaff(store, week, ctx), "They've already been invited.");
    const leo = of("Leo Grant").length;
    await wait(50);
    assert.ok(of("Nora Kim").every((s) => s.status === "confirmed") && of("Tessa Boyd").every((s) => s.status === "confirmed"));
    assert.ok(of("Leo Grant").every((s) => s.status === "out") && of("Omar Hayes").every((s) => s.status === "waiting"));
    assert.equal(store.problems.length, leo);
    await wait(30);
    assert.ok(of("Omar Hayes").every((s) => s.status === "confirmed"), "Omar replies after the reminder");
    await wait(80);
    assert.ok(!log.some((l) => l.includes("hasn't replied")));
    const p = store.problems.at(-1)!;
    assert.equal(p.why, "cancelled");
    const i = p.options.indexOf("Nora Kim");
    assert.ok(i >= 0, "Nora can cover the shift Tessa cancels");
    assert.ok(log.some((l) => l.includes("said yes 7 of 9 times")));
    assert.equal(await chooseCover(store, p.id, String(i), ctx), "Asked Nora.");
    assert.equal(await chooseCover(store, p.id, String(i), ctx), "Waiting for Nora to reply.", "a second tap does nothing");
    await wait(20);
    assert.equal(p.state, "covered");
    const covered = of("Nora Kim").find((s) => s.coverFor === "Tessa Boyd")!;
    assert.ok(canWork(schedule.people.find((x) => x.name === "Nora Kim")!, covered, of("Nora Kim").filter((s) => s !== covered), knowledge.limits), "cover keeps the rules");
    assert.equal(await chooseCover(store, p.id, "me", ctx), "This one is already sorted.");
    assert.equal(await chooseCover(store, store.problems[0].id, "me", ctx), "OK, it's yours.");
    if (show) console.log(log.join("\n\n"), "\n\n════════\n");
    // Building the week again starts over; old buttons do nothing.
    saveWeek(store, structuredClone(schedule));
    assert.ok(!store.problems.length && !store.out.length && store.queue.every((j) => j.do === "clock"));
    assert.equal(await chooseCover(store, p.id, "0", ctx), "That schedule was replaced.");
  }

  // Past shifts: reliable first, new people in the middle, sick days count for nothing.
  {
    const r = parseHistory([["A", "Covered"], ["A", "Covered"], ["B", "Said no to cover"], ["B", "No-show"], ["C", "Sick"], ["C", "Sick"]].map(([Name, w]) => ({ Name, "What happened": w })));
    assert.ok(reliability(r.A) > reliability(undefined) && reliability(undefined) > reliability(r.B));
    assert.equal(reliability(r.C), reliability(undefined));
    assert.throws(() => parseHistory([{ Nope: "" }]), /missing/);
    const { store } = setup();
    const shift = store.weeks[week].shifts.find((s) => s.outlet === "Hyde Park" && s.role === "barista")!;
    const own = candidates(store, { shift, who: shift.person!, tried: [], week }, knowledge).filter((c) => c.person.outlet === "Hyde Park").map((c) => reliability(c.person.record));
    assert.deepEqual(own, [...own].sort((a, b) => b - a));
    const none = setup(buildSchedule(staff, knowledge, costs, { week: "next", now: start }));
    await sickCall(none.store, { who: "nora", date: none.of("Nora Kim")[0].date }, none.ctx);
    assert.ok(!none.last().includes("said yes"), "works without past shifts");
  }

  // Swaps: straight away before invites, asked first afterwards.
  {
    const { store, ctx, log, of, last } = setup();
    const s = of("Tessa Boyd")[0];
    await swapShift(store, { who: "tessa", date: null }, ctx);
    assert.ok(last().includes("Which day?"));
    await swapShift(store, { who: "tessa", date: s.date }, ctx);
    const p = store.problems[0];
    const to = p.options[0];
    await chooseCover(store, p.id, "0", ctx);
    assert.equal(s.person, to);
    assert.equal(s.status, undefined);
    assert.ok(!log.some((l) => l.startsWith("[group]")), "nobody is told before invites");
    const keep = of("Finn York")[0];
    await swapShift(store, { who: "finn york", date: keep.date }, ctx);
    assert.equal(await chooseCover(store, store.problems.at(-1)!.id, "me", ctx), "Nothing changed.");
    assert.equal(keep.person, "Finn York");
  }

  {
    const { store, ctx, log, of, wait } = setup();
    await inviteStaff(store, week, ctx);
    await wait(50);
    const x = of("Tessa Boyd").find((s) => candidates(store, { shift: s, who: "Tessa Boyd", tried: [], week }, knowledge).slice(0, 5).some((c) => c.person.name === "Nora Kim"))!;
    await swapShift(store, { who: "tessa", date: x.date }, ctx);
    const q = store.problems.at(-1)!;
    assert.equal(await chooseCover(store, q.id, String(q.options.indexOf("Nora Kim")), ctx), "Asked Nora.");
    assert.equal(x.person, "Tessa Boyd", "kept until Nora says yes");
    await wait(15);
    assert.equal(x.person as string, "Nora Kim");
    assert.ok(log.some((l) => l.includes("you no longer have this shift")));
  }

  // Cover says no, and a sick call made twice.
  {
    const { store, ctx, of, last, wait } = setup();
    const s = of("Nora Kim").find((x) => candidates(store, { shift: x, who: "Nora Kim", tried: [], week }, knowledge).some((c) => ctx.bots.has(c.person.name)));
    assert.ok(s);
    await sickCall(store, { who: "nora", date: s.date }, ctx);
    const p = store.problems[0];
    assert.equal(p.why, "sick");
    const name = p.options[0];
    await chooseCover(store, p.id, "0", ctx);
    await wait(20);
    assert.ok(p.state === "open" && !p.options.includes(name) && last().includes("said no"));
    p.tried = schedule.people.map((x) => x.name);
    await sickCall(store, { who: "nora", date: s.date }, ctx);
    assert.ok(last().includes("Nobody can cover") && store.problems.length === 1);
    await sickCall(store, { who: "zelda", date: week }, ctx);
    assert.ok(last().includes("can't find"));
    await sickCall(store, { who: "nora", date: "2027-03-01" }, ctx);
    assert.ok(last().includes("no schedule"));
  }

  // Clock-ins.
  {
    const now = new Date(2026, 11, 7, 8, 0); // Monday, 8 AM
    const { store, ctx, last, wait } = setup(schedule, now);
    const job = store.queue.filter((j) => j.do === "clock");
    assert.equal(job.length, 7, "one a day");
    ctx.now = new Date(2026, 11, 7, 6, 0);
    await clockReport(store, ctx);
    assert.ok(last().includes("No shifts have started"));
    await wait(16 * 3600);
    const missed = store.problems.filter((p) => p.why === "no-show");
    assert.equal(missed.length, 1);
    if (show) console.log(last(), "\n\n════════\n");
    ctx.now = new Date(2026, 11, 7, 21, 0);
    await clockReport(store, ctx);
    assert.ok(last().includes("didn't clock in"));
    // Asked before the check is due, and after the server was off all day.
    const b = setup(schedule, new Date(2026, 11, 8, 20, 0));
    await clockReport(b.store, b.ctx);
    assert.equal(b.store.problems.length, 1);
    await b.wait(1);
    assert.equal(b.store.problems.length, 1, "an old no-show isn't sent late");
    const h = workedHours(schedule.shifts, new Date(2026, 11, 9, 20, 0))!;
    assert.ok(Math.abs(h.worked - h.planned) / h.planned < 0.05 && workedHours(schedule.shifts, start) === null);
  }

  // Days off.
  {
    const { store, ctx, log, last, wait } = setup();
    await askTimeOff(store, ctx);
    await wait(10);
    const o = store.dayOffs[0];
    assert.equal(o.person, "Omar Hayes");
    assert.ok(last().includes("Approve"));
    const had = store.weeks[week].shifts.some((s) => s.person === "Omar Hayes" && s.date === o.date);
    assert.equal(await decideDayOff(store, o.id, true, ctx), "Approved.");
    assert.equal(await decideDayOff(store, o.id, false, ctx), "You've already answered this one.");
    assert.equal(store.problems.length, had ? 1 : 0);
    saveWeek(store, structuredClone(schedule));
    assert.equal(store.dayOffs.length, 1, "kept when the schedule is built again");
    if (show) console.log(log.join("\n\n"), "\n\n════════\n");
  }

  // Real people in the staff group.
  {
    const { store, ctx, log, last, wait, of } = setup();
    await staffSays(store, 7, { do: "day-off", date: week }, ctx);
    assert.ok(last().includes("Tell me who you are"));
    await staffSays(store, 7, { do: "join", name: "Nora Kim" }, ctx);
    assert.ok(last().includes("already"), "a bot plays Nora");
    await staffSays(store, 7, { do: "join", name: "nina cruz" }, ctx);
    await staffSays(store, 8, { do: "join", name: "Nina Cruz" }, ctx);
    assert.ok(last().includes("already") && store.members["Nina Cruz"] === 7);
    await inviteStaff(store, week, ctx);
    assert.ok(log.some((l) => l.includes("tg://user?id=7") && l.includes("[ Yes ] [ No ]")));
    assert.equal((await staffTap(store, "rsvp", week, 7, true, 8, ctx)).notice, "This is for Nina.");
    assert.ok(of("Nina Cruz").every((s) => s.status === "waiting"));
    await wait(65);
    assert.ok(log.some((l) => l.includes("⏰") && l.includes("Nina")));
    await wait(60);
    assert.ok(log.some((l) => l.includes("Nina Cruz hasn't replied")));
    assert.ok((await staffTap(store, "rsvp", week, 7, true, 7, ctx)).line);
    assert.ok(of("Nina Cruz").every((s) => s.status === "confirmed"));
    assert.ok(!(await staffTap(store, "rsvp", week, 7, false, 7, ctx)).line, "answered once");
    const lead = of("Nina Cruz")[0];
    await staffSays(store, 7, { do: "cant", date: lead.date, sick: true }, ctx);
    assert.equal(lead.status, "out");
    // Nina is asked to cover, and never answers.
    const other = store.weeks[week].shifts.find((s) => s.role === "lead" && s.outlet === "Hyde Park" && s.person !== "Nina Cruz" && candidates(store, { shift: s, who: s.person!, tried: [], week }, knowledge).some((c) => c.person.name === "Nina Cruz"));
    if (other) {
      await sickCall(store, { who: other.person!.toLowerCase(), date: other.date }, ctx);
      const p = store.problems.at(-1)!;
      await chooseCover(store, p.id, String(p.options.indexOf("Nina Cruz")), ctx);
      await wait(65);
      assert.ok(p.state === "call" && last().includes("Nina hasn't replied") && last().includes("Call Nina: (312) 555-01"), "the manager is told to call");
      // Nina answers late, in Telegram.
      assert.equal((await staffTap(store, "ans", p.id, 7, true, 7, ctx)).notice, "Thanks! The shift is yours.");
      assert.equal(p.state, "covered");
    }
  }

  // Second jobs: in the schedule, never asked to cover. Old sheets without the column still read.
  {
    const { store, ctx, last } = setup();
    const iris = schedule.people.find((x) => x.name === "Iris Vega")!;
    assert.ok(iris.secondJob && iris.phone && schedule.shifts.some((x) => x.person === "Iris Vega"));
    for (const x of store.weeks[week].shifts.filter((y) => y.person && y.outlet === "Hyde Park")) assert.ok(!candidates(store, { shift: x, who: x.person!, tried: [], week }, knowledge).some((c) => c.person.secondJob), `${x.person} ${x.date}`);
    const x = store.weeks[week].shifts.find((y) => y.role === "barista" && y.outlet === "Hyde Park" && y.person && y.person !== "Iris Vega" && !store.weeks[week].shifts.some((z) => z.person === "Iris Vega" && z.date === y.date))!;
    await sickCall(store, { who: x.person!.toLowerCase(), date: x.date }, ctx);
    assert.ok(last().includes("Not asked, second job: Iris Vega"), "the manager sees who was skipped");
    const old = staff.map(({ "Second job": _, Phone: __, ...r }) => r);
    assert.ok(parseStaffSheet(old, knowledge.outlets.map((o) => o.name)).people.every((p) => !p.secondJob && !p.phone));
  }

  // Nobody answers: the manager is told to call. Omar never answers cover requests.
  for (const said of ["next", "called"] as const) {
    const { store, ctx, last, wait, of } = setup();
    await inviteStaff(store, week, ctx);
    await wait(90);
    const x = store.weeks[week].shifts.find((y) => y.person && y.status === "confirmed" && y.person !== "Omar Hayes" && candidates(store, { shift: y, who: y.person, tried: [], week }, knowledge).some((c) => c.person.name === "Omar Hayes"))!;
    const who = x.person!;
    await sickCall(store, { who: who.toLowerCase(), date: x.date }, ctx);
    const p = store.problems.at(-1)!;
    assert.equal(await chooseCover(store, p.id, String(p.options.indexOf("Omar Hayes")), ctx), "Asked Omar.");
    await wait(30);
    assert.equal(p.state, "asked", "no reply yet");
    await wait(35);
    assert.ok((p.state as string) === "call" && last().includes("Omar hasn't replied") && last().includes("Call Omar: (312) 555-0187") && last().includes("[ Omar will cover ]"));
    assert.equal(askedFor(store, week, { ...p.shift, status: "out" }), "Omar Hayes");
    if (show && said === "next") console.log(last(), "\n\n════════\n");
    assert.equal(await chooseCover(store, p.id, "0", ctx), "Call Omar, then tap what they said.");
    if (said === "next") {
      assert.equal(await chooseCover(store, p.id, "next", ctx), "Here's who else can cover.");
      assert.ok((p.state as string) === "open" && p.tried.includes("Omar Hayes") && !p.options.includes("Omar Hayes") && last().includes("Omar didn't pick up"));
    } else {
      assert.equal(await chooseCover(store, p.id, "called", ctx), "Omar has the shift.");
      assert.ok((p.state as string) === "covered" && of("Omar Hayes").some((s) => s.coverFor === who && s.date === x.date));
      assert.equal(await chooseCover(store, p.id, "next", ctx), "This one is already sorted.");
    }
  }

  // Meal breaks: a reminder halfway through a long shift, before its 5th hour ends; none if the shift moved.
  {
    const { store, ctx, log, wait, of } = setup();
    const { breakAfter, breakMinutes } = knowledge.limits;
    assert.ok(breakMinutes > 0, "the knowledge base has a meal break");
    await inviteStaff(store, week, ctx);
    await wait(20);
    const nora = of("Nora Kim").find((s) => hoursOf(s) >= breakAfter)!;
    const job = store.queue.find((j) => j.do === "break" && j.person === "Nora Kim" && j.date === nora.date)!;
    assert.equal(job.at, startOf(nora) + Math.min(hoursOf(nora) / 2, 4.5) * 3_600_000);
    assert.ok(!store.queue.some((j) => j.do === "break" && of("Nora Kim").some((s) => s.date === j.date && hoursOf(s) < breakAfter)), "short shifts get none");
    const tessa = store.queue.find((j) => j.do === "break" && j.person === "Tessa Boyd")!;
    store.weeks[week].shifts.find((s) => s.person === "Tessa Boyd" && s.date === tessa.date)!.person = "Someone Else";
    const said = log.length;
    for (const j of [job, tessa]) {
      ctx.now = new Date(j.at);
      await runJob(store, j, ctx);
    }
    const sent = log.slice(said);
    assert.ok(sent.some((l) => l.includes("🍽️") && l.includes("Nora") && l.includes(`${breakMinutes}-minute`)) && !sent.some((l) => l.includes("Tessa")));
  }

  // Swaps staff ask for: offered in the group, a colleague takes it, the manager approves.
  {
    const { store, ctx, log, last, wait, of } = setup();
    await staffSays(store, 7, { do: "join", name: "Dean Ito" }, ctx);
    await staffSays(store, 9, { do: "join", name: "Iris Vega" }, ctx);
    await inviteStaff(store, week, ctx);
    await staffTap(store, "rsvp", week, 7, true, 7, ctx);
    const d = of("Dean Ito").find((s) => candidates(store, { shift: s, who: "Dean Ito", tried: [], week }, knowledge).some((c) => c.person.name === "Nora Kim"))!;
    await staffSays(store, 7, { do: "swap", date: null }, ctx);
    assert.ok(last().includes("which day?"));
    await staffSays(store, 7, { do: "swap", date: d.date }, ctx);
    const t = store.trades.at(-1)!;
    assert.ok(t.state === "offered" && last().includes("[ I'll take it ]") && last().includes("Nora"));
    await staffSays(store, 7, { do: "swap", date: d.date }, ctx);
    assert.ok(last().includes("already up for swap"));
    assert.equal((await staffTake(store, t.id, 7, ctx)).notice, "That's your own shift.");
    assert.equal((await staffTake(store, t.id, 9, ctx)).notice, "You can't take this one within the rules.", "second job");
    await wait(10);
    assert.ok((t.state as string) === "approve" && t.taker === "Nora Kim" && log.some((l) => l.includes("[ Approve: Nora takes it ]")));
    assert.equal(d.person, "Dean Ito", "nothing moves before the manager says yes");
    assert.equal(await decideTrade(store, t.id, false, ctx), "Declined.");
    assert.ok(d.person === "Dean Ito" && last().includes("said no to this swap"));
    await staffSays(store, 7, { do: "swap", date: d.date }, ctx);
    const u = store.trades.at(-1)!;
    await wait(10);
    assert.equal(await decideTrade(store, u.id, true, ctx), "Approved.");
    assert.equal(await decideTrade(store, u.id, true, ctx), "You've already answered this one.");
    assert.ok((d.person as string) === "Nora Kim" && d.status === "confirmed" && d.coverFor === "Dean Ito" && last().includes("the swap is approved"));
    if (show) console.log(log.join("\n\n"), "\n\n════════\n");
  }
  // Omar asks to swap in the demo, after he confirms.
  {
    const { store, ctx, log, wait } = setup();
    await inviteStaff(store, week, ctx);
    await wait(400);
    const t = store.trades.find((x) => x.from === "Omar Hayes");
    assert.ok(t && log.some((l) => l.startsWith("[Omar Hayes] Could someone take my shift")));
    if (t.state === "approve") assert.equal(t.taker, "Nora Kim");
  }

  // A manager's own chat only reaches their outlets.
  {
    const { store, ctx, last, of } = setup();
    const boss = knowledge.managers.find((m) => m.name === "Elena Torres")!.id;
    const elena: Ctx = { ...ctx, chat: "elena", boss };
    await sickCall(store, { who: "nora", date: of("Nora Kim")[0].date }, elena);
    assert.ok(last().startsWith("[elena]") && last().includes("Marcus Reed") && !store.problems.length);
    await sickCall(store, { who: "nora", date: of("Nora Kim")[0].date }, ctx);
    assert.equal(await chooseCover(store, store.problems[0].id, "0", elena), "Another manager looks after this outlet.");
    assert.equal(await inviteStaff(store, week, elena), "None of your staff are on Telegram.");
  }

  const sick: [string, string, string][] = [
    ["Tessa is sick Tuesday", "tessa", "2026-12-08"],
    ["tessa's sick", "tessa", "2026-12-04"],
    ["Tessa Boyd called in sick tomorrow", "tessa boyd", "2026-12-05"],
    ["Tessa can’t make it on Monday", "tessa", "2026-12-07"],
    ["Leo can't work Thurs", "leo", "2026-12-10"],
    ["Nora is a no-show", "nora", "2026-12-04"],
    ["Leo didn't show up", "leo", "2026-12-04"],
    ["Who can cover for Tessa on Wednesday?", "tessa", "2026-12-09"],
    ["who can cover Tessa's shift tomorrow?", "tessa", "2026-12-05"],
  ];
  for (const [t, who, date] of sick) assert.deepEqual(parseManager(t, start), { do: "sick", who, date }, t);
  for (const [t, who, date] of [["Swap Tessa on Wednesday", "tessa", "2026-12-09"], ["swap Tessa", "tessa", null], ["Replace Leo Grant's shift Friday", "leo grant", "2026-12-04"], ["Take Tessa off Wednesday", "tessa", "2026-12-09"]] as const) assert.deepEqual(parseManager(t, start), { do: "swap", who, date }, t);
  for (const t of ["Who hasn't clocked in?", "has everyone clocked in?", "clock-ins"]) assert.deepEqual(parseManager(t, start), { do: "clock" }, t);
  for (const t of ["Any time off?", "Any time off requests?", "who needs a day off"]) assert.deepEqual(parseManager(t, start), { do: "time-off" }, t);
  for (const t of ["How did we do Tuesday?", "staff 28%", "food 32%", "How many people called in sick?", "I can't make it", "what is the sick pay", "Is Tessa sick?", "Why did DoorDash charge us?", "they can't come in", "costs", "take 5% off staff", "swap the menu", "How much time off costs us?"]) assert.equal(parseManager(t, start), null, t);

  // From the dashboard: the same steps, without Telegram buttons.
  {
    const { store, ctx, log, wait, of } = setup();
    await inviteStaff(store, week, ctx);
    await wait(30);
    const s = of("Tessa Boyd").find((x) => coverOptions(store, week, { ...x }, ctx).some((c) => c.name === "Nora Kim"))!;
    const ref = { date: s.date, outlet: s.outlet, part: s.part, role: s.role, person: s.person };
    assert.match(await markOut(store, week, ref, ctx), /marked as can't work/);
    assert.match(await markOut(store, week, ref, ctx), /already marked/);
    const telegramOptions = [...store.problems.at(-1)!.options];
    const options = coverOptions(store, week, ref, ctx);
    const phone = options.find((c) => !c.telegram)!;
    assert.ok(options.find((c) => c.name === "Nora Kim")!.ask && !phone.ask);
    assert.match(await takeShift(store, week, ref, "Nobody Here", ctx), /can't take/);
    assert.equal(await takeShift(store, week, ref, "Nora Kim", ctx), "Asked Nora.");
    assert.deepEqual(store.problems.at(-1)!.options.slice(0, telegramOptions.length), telegramOptions, "Telegram's buttons still mean the same people");
    assert.equal(askedFor(store, week, s), "Nora Kim");
    assert.match(await takeShift(store, week, ref, phone.name, ctx), /Waiting for Nora/);
    await wait(10);
    assert.ok(s.person === "Nora Kim" && s.coverFor === "Tessa Boyd" && s.status === "confirmed");
    // Someone who isn't on Telegram is given it, and the owner is told to let them know.
    const t = of("Leo Grant").find((x) => x.status === "out" && coverOptions(store, week, { ...x }, ctx).some((c) => !c.telegram))!;
    const other = coverOptions(store, week, { ...t }, ctx).find((c) => !c.telegram)!.name;
    assert.match(await takeShift(store, week, { ...t }, other, ctx), /let them know/);
    assert.equal(t.person, other);
    assert.match(await takeShift(store, week, ref, "Nora Kim", ctx), /changed since/);
    if (show) console.log(log.join("\n"));
  }
  {
    const { store, ctx, log, of } = setup();
    // Before invites, a change is immediate and nobody is messaged. After the shift, nothing can change.
    const s = of("Dean Ito")[0];
    const ref = { ...s };
    const to = coverOptions(store, week, ref, ctx)[0];
    assert.equal(to.ask, false);
    const said = log.length;
    assert.match(await takeShift(store, week, ref, to.name, ctx), /has the shift/);
    assert.ok(s.person === to.name && log.length === said);
    ctx.now = new Date(2026, 11, 20);
    assert.equal(await takeShift(store, week, { ...s }, "Dean Ito", ctx), "This shift is over.");
  }

  assert.deepEqual(parseStaff("I'm Nina Cruz", start), { do: "join", name: "Nina Cruz" });
  assert.deepEqual(parseStaff("Can I have Friday off?", new Date(2026, 11, 5, 12)), { do: "day-off", date: "2026-12-11" });
  assert.deepEqual(parseStaff("I need a day off", start), { do: "day-off", date: null });
  assert.deepEqual(parseStaff("I can't make Tuesday", start), { do: "cant", date: "2026-12-08", sick: false });
  assert.deepEqual(parseStaff("I’m sick today", start), { do: "cant", date: "2026-12-04", sick: true });
  for (const t of ["lol", "see you Friday", "I'm late", "thanks!", "I'm so tired"]) assert.equal(parseStaff(t, start), null, t);
  for (const [t, date] of [["Can someone take my Friday?", "2026-12-04"], ["could anyone cover my shift on Saturday", "2026-12-05"], ["Can I swap Tuesday?", "2026-12-08"], ["I need to swap my shift", null], ["Can somebody take my shift for me tomorrow?", "2026-12-05"]] as const) assert.deepEqual(parseStaff(t, start), { do: "swap", date }, t);
  assert.equal(parseStaff("I can't make Friday, can someone take my shift?", start)?.do, "cant", "can't work goes to the manager straight away");

  console.log("All checks passed.");
}
void main();

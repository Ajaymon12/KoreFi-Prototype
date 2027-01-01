// Checks the Schedule agent's invites, cover, swaps, days off, reminders and clock-ins (lib/moncafe/server/cover) with a
// fake Telegram: nothing is sent or saved.
// Run: npx tsx --env-file=.env.local scripts/moncafe-cover-test.ts   (add "show" to print the messages)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEMO_STAFF } from "../src/lib/moncafe/demoStaff";
import { workedHours } from "../src/lib/moncafe/server/clockins";
import { askedFor, askTimeOff, botTap, candidates, chooseCover, clockReport, coverOptions, decideDayOff, decideTrade, emptyStore, inviteStaff, markOut, openingNow, runJob, saveWeek, sickCall, staffSays, staffTake, staffTap, swapShift, takeShift, type Ctx, type Store } from "../src/lib/moncafe/server/cover";
import { getKnowledge } from "../src/lib/moncafe/server/knowledge";
import { parseManager, parseStaff } from "../src/lib/moncafe/server/phrases";
import { startOf } from "../src/lib/moncafe/server/clockins";
import { handleWhatsApp, withWhatsApp } from "../src/lib/moncafe/server/whatsapp";
import { buildSchedule, canWork, hoursOf, parseHistory, parseStaff as parseStaffSheet, reliability } from "../src/lib/moncafe/server/schedule";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";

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
    assert.ok(!store.problems.length && !store.out.length && store.queue.every((j) => j.do === "late-ask"));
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
    const job = store.queue.filter((j) => j.do === "late-ask");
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

  // A heads-up before each shift: hours before, or the evening before for early ones; none if the shift moved.
  {
    const early = { ...knowledge, limits: { ...knowledge.limits, remindBefore: 3 } };
    const { store, ctx, log, wait, of } = setup();
    ctx.knowledge = early;
    await inviteStaff(store, week, ctx);
    await wait(20);
    const jobs = store.queue.filter((j) => j.do === "soon" && j.person === "Nora Kim");
    assert.equal(jobs.length, of("Nora Kim").length, "one a shift");
    for (const j of jobs) {
      const s = of("Nora Kim").find((x) => x.date === j.date)!;
      const at = new Date(j.at);
      assert.ok(at.getHours() >= 6 && j.at < startOf(s));
      assert.ok(j.at === startOf(s) - 3 * 3_600_000 || at.getHours() === 20, `${s.date} ${s.start}`);
    }
    const [first, second] = jobs;
    of("Nora Kim").find((x) => x.date === second.date)!.person = "Someone Else";
    const said = log.length;
    for (const j of [first, second]) {
      ctx.now = new Date(j.at);
      await runJob(store, j, ctx);
    }
    const sent = log.slice(said);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].includes("Nora") && sent[0].includes("you're working") && sent[0].includes("Starts in"));
    if (show) console.log(sent[0], "\n\n════════\n");
    const off = setup();
    off.ctx.knowledge = { ...knowledge, limits: { ...knowledge.limits, remindBefore: 0 } };
    await inviteStaff(off.store, week, off.ctx);
    assert.ok(!off.store.queue.some((j) => j.do === "soon"));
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

  // WhatsApp: private messages, numbers instead of buttons, one phone can be manager and staff.
  {
    const { store, ctx, log } = setup();
    const sent: [number, string][] = [];
    const send = async (phone: number, body: string) => void sent.push([phone, body]);
    const to = (phone: number) => sent.filter(([p]) => p === phone).map(([, b]) => b);
    const say = (phone: number, text: string) => handleWhatsApp(store, phone, text, ctx, send);
    /** The number to reply for a choice, from the latest message offering it. */
    const number = (phone: number, label: string) => [...to(phone)].reverse().flatMap((b) => b.split("\n")).map((l) => new RegExp(`Reply \\*(\\d+)\\* for “${label}`).exec(l)?.[1]).find(Boolean)!;
    const [boss, staffer] = [919000000001, 919000000002];
    await say(boss, "join silver-tiger");
    assert.equal(sent.length, 0);
    await say(boss, "hi");
    assert.ok(to(boss)[0].includes("schedule agent"));
    await say(boss, "manager");
    await say(staffer, "manager");
    assert.ok(to(staffer).at(-1)!.includes("already the manager"));
    await say(staffer, "I'm Nobody Here");
    assert.ok(to(staffer).at(-1)!.includes("can't find") && !log.some((l) => l.includes("Nobody Here")), "only the sender hears it");
    await say(staffer, "I'm Dean Ito");
    assert.ok(to(staffer).at(-1)!.includes("Hi *Dean*"));
    const group = () => log.filter((l) => l.startsWith("[group]"));
    assert.equal(group().length, 0);
    await say(boss, "invite");
    const invite = to(staffer).at(-1)!;
    assert.ok(invite.includes("your shifts at Hyde Park") && invite.includes("for “Yes”"));
    assert.ok(!group().some((l) => l.includes("Dean")), "Dean's invite isn't in the group");
    assert.ok(group().some((l) => l.includes("Nora")), "bots still get theirs there");
    await say(staffer, number(staffer, "Yes"));
    const dean = () => store.weeks[week].shifts.filter((s) => s.person === "Dean Ito");
    assert.ok(dean().every((s) => s.status === "confirmed"));
    // Dean can't work: the manager picks Nora by number.
    const s = dean().find((x) => candidates(store, { shift: x, who: "Dean Ito", tried: [], week }, knowledge).some((c) => c.person.name === "Nora Kim"))!;
    await say(boss, `Dean is sick ${new Date(`${s.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" })}`);
    const n = number(boss, "Ask Nora");
    assert.ok(n);
    await say(staffer, n);
    assert.ok(to(staffer).at(-1)!.includes("doesn't match"), "numbers belong to one phone");
    await say(boss, n);
    assert.equal(to(boss).at(-1), "Asked Nora.");
    if (show) console.log(sent.map(([p, b]) => `[${p === boss ? "manager" : "Dean"}] ${b}`).join("\n\n"));
    // A send that fails doesn't stop the rest.
    const broken = withWhatsApp(ctx, store, async () => Promise.reject(new Error("Twilio: limit")));
    await broken.io.manager("owner", "x");
    assert.ok(log.at(-1)!.includes("wasn't sent"));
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
  for (const [t, missed] of [["done", []], ["All done ✅", []], ["Done except 3", [3]], ["done, except 3 and 5", [3, 5]], ["not 4", [4]], ["skipped 2, 6", [2, 6]]] as const) assert.deepEqual(parseStaff(t, start), { do: "checklist", missed }, t);
  for (const t of ["How do we make a matcha latte?", "where are the oat milk cartons", "Is the bakery delivery here?"]) assert.equal(parseStaff(t, start)?.do, "ask", t);
  for (const t of ["lol", "ok?", "see you Friday"]) assert.notEqual(parseStaff(t, start)?.do, "ask", t);
  for (const t of ["Send the opening checklist", "opening checklist", "send today's opening checklist now"]) assert.deepEqual(parseManager(t, start), { do: "checklist" }, t);

  // The Staff guide: the opening checklist, monthly upkeep and staff questions.
  {
    const { store, ctx, log, wait } = setup();
    saveWeek(store, structuredClone(schedule), knowledge);
    assert.ok(store.queue.some((j) => j.do === "upkeep" && j.date === "2026-12-10"), "the 10th's upkeep (descale) is queued");
    await inviteStaff(store, week, ctx);
    // The first Hyde Park morning a bot works, after the invites are answered.
    await wait(50);
    // Only the Staff guide's jobs: the bots' scripted cancels and swaps would move the shifts.
    store.queue = store.queue.filter((j) => j.do === "open" || j.do === "upkeep");
    const open = store.queue.filter((j) => j.do === "open" && j.outlet === "Hyde Park").sort((a, b) => a.at - b.at);
    assert.ok(open.length, "Hyde Park's mornings get an opening job");
    ctx.now = new Date(open[0].at - 1000);
    await wait(90);
    const c = store.checklists![0];
    assert.ok(c && c.outlet === "Hyde Park" && DEMO_STAFF.some((d) => d.name === c.person), "a bot on the morning shift opens");
    assert.ok(log.some((l) => l.startsWith("[group] ☀️") && l.includes("1. Turn on the espresso machine")));
    if (c.person === "Omar Hayes") assert.ok(log.some((l) => l.includes("hasn't confirmed the opening checklist")), "no reply: the manager is told");
    else if (c.person === "Tessa Boyd") assert.ok(c.state === "done" && log.some((l) => l.includes("these aren't done:\n3. Check the bakery delivery")));
    else assert.ok(c.state === "done" && c.missed.length === 0);
    // Asked again by the manager: it isn't sent twice.
    ctx.now = new Date(open[0].at + 5 * 60_000);
    await openingNow(store, ctx);
    assert.match(log.at(-1)!, /Hyde Park: .*(already has it)/);
    // Upkeep on the 10th: one message per manager chat (here, everything goes to the owner).
    ctx.now = new Date(2026, 11, 10, 7, 59);
    const said = log.length;
    await wait(120);
    assert.equal(log.slice(said).filter((l) => l.includes("Monthly upkeep today") && l.includes("descale the espresso machine")).length, 1);
    // A question: answered with the person tagged; chatter (null) gets nothing.
    store.members["Nina Cruz"] = 42;
    ctx.answer = async (q) => (q.includes("matcha") ? "2 tsp matcha in 2 oz hot water, then 9 oz steamed milk." : null);
    await staffSays(store, 42, { do: "ask", text: "How do we make a matcha latte?" }, ctx);
    assert.match(log.at(-1)!, /^\[group\] <a href="tg:\/\/user\?id=42">Nina<\/a>, 2 tsp matcha/);
    const n = log.length;
    await staffSays(store, 42, { do: "ask", text: "anyone want pizza?" }, ctx);
    assert.equal(log.length, n);
    // "done" with nothing open is just talk.
    await staffSays(store, 42, { do: "checklist", missed: [] }, ctx);
    assert.equal(log.length, n);
    if (show) console.log(log.join("\n\n"));
  }

  // Schedule agent 2's auto-chase: the next person who can take it without overtime is asked by itself; no reply →
  // a call; still nothing → the next person (here nobody else is on Telegram, so the manager gets the usual list).
  {
    const { store, ctx, log, wait } = setup();
    ctx.bots = new Map([["Nora Kim", "nora"], ["Omar Hayes", "omar"]]);
    const calls: { name: string; phone?: string | null; say: string }[] = [];
    ctx.io.call = async (name, phone, say) => (calls.push({ name, phone, say }), "+13125550188, queued");
    store.autoChase = { week, callAfter: 60_000 };
    const s = store.weeks[week].shifts.find((x) => x.person === "Nora Kim" && candidates(store, { shift: x, who: "Nora Kim", tried: [], week }, knowledge).some((c) => c.person.name === "Omar Hayes"));
    assert.ok(s, "a Nora shift Omar could cover");
    await sickCall(store, { who: "nora", date: s.date }, ctx);
    const p = store.problems[0];
    assert.equal(p.asked, "Omar Hayes", "Omar is asked without the manager");
    assert.ok(log.some((l) => l.includes("Chasing cover for you") && l.includes("no overtime")));
    const sent = () => log.filter((l) => l.startsWith("[owner]") && l.includes(`${p.shift.date.slice(8).replace(/^0/, "")},`)).length;
    const cards = sent();
    const omar = schedule.people.find((x) => x.name === "Omar Hayes")!;
    const hours = store.weeks[week].shifts.filter((x) => x.person === "Omar Hayes").reduce((n, x) => n + hoursOf(x), 0);
    assert.ok(hours <= Math.min(omar.maxHours, knowledge.limits.maxHours), "taking it keeps Omar under his cap");
    await wait(61);
    assert.equal(calls.length, 1, "no reply in a minute: Omar is called");
    assert.ok(calls[0].name === "Omar Hayes" && calls[0].say.includes("cover a shift"));
    assert.ok(log.some((l) => l.includes("edit") && l.includes("so I called")), "the call is a line on the same message");
    assert.equal(sent(), cards, "no new message for the call");
    await wait(61);
    assert.ok(p.tried.includes("Omar Hayes") && p.asked === undefined, "still nothing: the chase moves on");
    assert.ok(log.some((l) => l.includes("edit") && l.includes("didn't answer the message or the call") && l.includes("Nobody else on Telegram")));
    assert.equal(calls.length, 1);
    if (show) console.log(log.slice(-4).join("\n\n"));
  }

  // Auto-chase, someone says no and the next says yes: one message for the shift, updated, never a second one.
  {
    const { store, ctx, log, wait } = setup();
    store.autoChase = { week, callAfter: 60_000 };
    // Nora (who says yes) usually comes first: make her the least reliable so someone who says no is asked before her.
    const nora = store.weeks[week].people.find((x) => x.name === "Nora Kim")!;
    nora.record = { ...(nora.record ?? {}), asked: 10, yes: 0 } as typeof nora.record;
    const ids: Record<string, string> = { "Tessa Boyd": "tessa", "Leo Grant": "leo", "Omar Hayes": "omar" };
    const s = store.weeks[week].shifts.find((x) => {
      if (!x.person || !(x.person in ids)) return false;
      const tg = candidates(store, { shift: x, who: x.person, tried: [], week }, knowledge).filter((c) => ctx.bots.has(c.person.name)).map((c) => c.person.name);
      return (tg[0] === "Tessa Boyd" || tg[0] === "Leo Grant") && tg.includes("Nora Kim");
    });
    if (s) {
      const who = s.person!;
      await sickCall(store, { who: ids[who], date: s.date }, ctx);
      const p = store.problems[0];
      await wait(130);
      assert.equal(p.state, "covered");
      const mine = log.filter((l) => l.includes(`${who} is off sick`));
      assert.equal(mine.filter((l) => l.startsWith("[owner]")).length, 1, "one message for the shift");
      assert.ok(mine.at(-1)!.includes("said no.") && mine.at(-1)!.includes("Nora said yes"));
      if (show) console.log(mine.at(-1));
    } else assert.fail("no shift where someone who says no is asked before Nora");
  }

  // Schedule agent 2's hands-on demo: the bots never answer by themselves; invites go to Nora, Tessa and Leo in their
  // own bots' chats, the presenter taps, and a yes can later be taken back, which starts the manager's chase.
  {
    const { store, ctx, log, wait, of } = setup();
    const dms: { name: string; html: string; buttons?: { text: string; data?: string }[][] }[] = [];
    ctx.io.dm = async (name, html, buttons) => (dms.push({ name, html, buttons }), dms.length);
    const calls: string[] = [];
    ctx.io.call = async (name) => (calls.push(name), "queued");
    store.autoChase = { week, callAfter: 60_000 };
    store.handsOn = { week, only: ["Nora Kim", "Tessa Boyd", "Leo Grant"], chat: "elena" };
    // A manager who doesn't run Hyde Park taps it: still the demo's three.
    const boss = knowledge.managers.find((m) => m.id !== knowledge.outlets.find((o) => o.name === "Hyde Park")!.managerId)!.id;
    const dm = ctx.io.dm!;
    ctx.io.dm = async () => null;
    assert.equal(await inviteStaff(store, week, { ...ctx, boss }), "Nora, Tessa and Leo couldn't be sent theirs: open their bots in Telegram, press Start, then tap Invite staff again.");
    ctx.io.dm = dm;
    assert.equal(await inviteStaff(store, week, { ...ctx, boss }), "Invited Nora, Tessa and Leo.");
    assert.deepEqual(dms.map((d) => d.name), ["Nora Kim", "Tessa Boyd", "Leo Grant"]);
    assert.ok(dms.every((d) => d.buttons?.[0].map((b) => b.text).join() === "Yes,No"));
    assert.ok(!log.some((l) => l.startsWith("[group]")), "nothing in the staff group");
    await wait(300);
    assert.ok(["Nora Kim", "Tessa Boyd", "Leo Grant"].every((n) => of(n).every((s) => s.status === "waiting")), "no bot answered by itself");
    const yes = await botTap(store, "Nora Kim", `rsvp:${week}:y`, ctx);
    assert.ok(log.some((l) => l.startsWith("[elena] ✅ <b>Nora said yes</b>")), "the manager hears the yes");
    assert.ok(of("Nora Kim").every((s) => s.status === "confirmed") && yes.buttons!.length > 0 && yes.buttons![0][0].text.startsWith("Can't make"));
    // A no to several shifts asks which one, and cancels nothing yet.
    const which = await botTap(store, "Leo Grant", `rsvp:${week}:n`, ctx);
    assert.ok(which.line!.includes("Which") && of("Leo Grant").every((s) => s.status === "waiting") && !store.problems.some((p) => p.who === "Leo Grant"));
    assert.ok(dms.at(-1)!.name === "Leo Grant" && dms.at(-1)!.buttons!.length === of("Leo Grant").length + 2, "a button for each shift, none, and all");
    const no = await botTap(store, "Leo Grant", `skip:${week}:0:all`, ctx);
    assert.ok(no.line!.includes("can't make") && store.problems.some((p) => p.who === "Leo Grant" && p.why === "declined"));
    assert.ok(dms.at(-1)!.html.includes("another day or shift"), "asked if they could do another shift instead");
    assert.ok(log.some((l) => l.includes("Leo Grant can't work") && l.includes("Chasing cover for you")));
    // Nora takes one back: the manager's chase starts for it.
    const before = store.problems.length;
    const date = yes.buttons![0][0].data!.split(":")[2];
    const drop = await botTap(store, "Nora Kim", `drop:${week}:${date}`, ctx);
    assert.ok(drop.line!.includes("any more") && store.problems.length === before + 1 && store.problems.at(-1)!.why === "cancelled");
    assert.ok(log.some((l) => l.startsWith("[elena]") && l.includes("Nora Kim cancelled")), "and the take-back, in the same chat");
    assert.ok(store.problems.every((p) => p.chat === "elena"));
    // Cover asks go to the bots' chats too, and nobody answering means a call.
    const asked = store.problems.at(-1)!.asked;
    assert.ok(asked && dms.some((d) => d.name === asked && d.html.includes("can you cover")));
    await wait(61);
    assert.ok(calls.includes(asked!), "no answer: called");

    // In their own words (the plain word match: the AI is off here). Tessa can't do one of her shifts, but is free another day.
    const { staffReply } = await import("../src/lib/moncafe/server/cover");
    const ai = { a: process.env.AI_API_KEY, o: process.env.OPENCODE_API_KEY };
    process.env.AI_API_KEY = process.env.OPENCODE_API_KEY = "";
    try {
      const t = of("Tessa Boyd").filter((s) => s.status === "waiting");
      assert.ok(t.length > 1, "Tessa has several shifts to choose from");
      {
        const day = (d: string) => ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][new Date(`${d}T00:00:00Z`).getUTCDay()];
        const free = day(t[1].date);
        const before = store.problems.length;
        assert.equal(await staffReply(store, "Tessa Boyd", `No, I can't do ${day(t[0].date)} but I'm free ${free}`, ctx), true);
        assert.equal(t[0].status, "out", "only the shift she named is cancelled");
        assert.ok(t.slice(1).every((s) => s.status === "confirmed"), "the others are kept for her");
        assert.equal(store.problems.length, before + 1);
        assert.ok(store.free?.some((f) => f.person === "Tessa Boyd"), "when she's free is kept");
        assert.ok(dms.at(-1)!.html.includes("can't make"), "and she is told what was understood");
      }
      assert.equal(await staffReply(store, "Nora Kim", "what time do we open?", ctx), false, "a question isn't a reply about shifts");
    } finally {
      process.env.AI_API_KEY = ai.a ?? "";
      process.env.OPENCODE_API_KEY = ai.o ?? "";
    }
  }

  // The real call's request (Twilio Calls.json with the message as TwiML), and the demo's one number for every call.
  {
    const { placeCall, callTarget, callTwiml } = await import("../src/lib/moncafe/server/twilio");
    const env = { ...process.env };
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_VOICE_FROM: "+15550001111", MONCAFE_CALL_TO: "" });
    assert.equal(callTarget("(312) 555-0183"), "+13125550183");
    assert.equal(callTarget(""), null);
    process.env.MONCAFE_CALL_TO = "+447700900123";
    assert.equal(callTarget("(312) 555-0183"), "+447700900123");
    assert.ok(callTwiml("Tom & <Jerry>").includes("Tom &amp; &lt;Jerry&gt;"));
    const real = globalThis.fetch;
    let sent: { url: string; body: URLSearchParams } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => ((sent = { url, body: init.body as URLSearchParams }), new Response(JSON.stringify({ sid: "CA1", status: "queued" }), { status: 201 }))) as typeof fetch;
    try {
      assert.deepEqual(await placeCall("3125550183", "Hi Omar"), { to: "+447700900123", status: "queued", sid: "CA1" });
      assert.ok(sent!.url.endsWith("/Accounts/AC1/Calls.json"));
      assert.equal(sent!.body.get("From"), "+15550001111");
      assert.ok(sent!.body.get("Twiml")!.includes("Hi Omar"));
      process.env.TWILIO_VOICE_FROM = "";
      await assert.rejects(placeCall("3125550183", "x"), /TWILIO_VOICE_FROM/);
    } finally {
      globalThis.fetch = real;
      for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM", "MONCAFE_CALL_TO"]) {
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      }
    }
  }

  // Borrowing from another store: within a ride, never from far away, and the ride is on every option.
  {
    const { rideBetween, MAX_RIDE_MILES } = await import("../src/lib/moncafe/server/travel");
    const near = rideBetween("87th & Stoney", "Hyde Park")!;
    assert.ok(near.miles > 0 && near.miles <= MAX_RIDE_MILES && near.cost >= 10, `87th & Stoney is close: ${JSON.stringify(near)}`);
    assert.ok(rideBetween("Gurnee", "Hyde Park")!.miles > MAX_RIDE_MILES, "Gurnee is too far");
    assert.deepEqual(rideBetween("Hyde Park", "Hyde Park"), { miles: 0, cost: 0 });
    const { store, ctx } = setup();
    const shift = store.weeks[week].shifts.find((x) => x.outlet === "Hyde Park" && x.person && x.role === "barista")!;
    const can = candidates(store, { shift, who: shift.person!, tried: [], week }, knowledge) as unknown as { person: { name: string; outlet: string }; ride: number }[];
    assert.ok(can.every((c) => c.person.outlet === "Hyde Park" || (rideBetween(c.person.outlet, "Hyde Park")?.miles ?? 99) <= MAX_RIDE_MILES), "nobody from too far");
    const firstAway = can.findIndex((c) => c.person.outlet !== "Hyde Park");
    assert.ok(firstAway < 0 || can.slice(firstAway).every((c) => c.person.outlet !== "Hyde Park"), "Hyde Park's own people first");
    assert.ok(can.filter((c) => c.person.outlet !== "Hyde Park").every((c, i, xs) => i === 0 || xs[i - 1].ride <= c.ride), "then the cheapest ride");
  }

  // The manager's notes on their team change who's asked first, or leave someone out, and say why.
  {
    const { store, ctx, log } = setup();
    const shift = store.weeks[week].shifts.find((x) => x.outlet === "Hyde Park" && x.person && x.role === "barista" && candidates(store, { shift: x, who: x.person!, tried: [], week }, knowledge).length >= 3)!;
    const can = candidates(store, { shift, who: shift.person!, tried: [], week }, knowledge).map((c) => c.person.name);
    const [a, b, c] = can;
    let asked = 0;
    ctx.judge = async () => (asked++, { order: [c, ...can.filter((n) => n !== c && n !== a)], why: { [c]: "Your go-to closer" }, skip: { [a]: "Sundays are family day" } });
    store.autoChase = { week, callAfter: 60_000 };
    store.handsOn = { week, only: [] };
    await markOut(store, week, { ...shift, person: shift.person }, ctx);
    const p = store.problems.at(-1)!;
    const card = log.filter((l) => l.includes("Chasing cover for you")).at(-1) ?? log.at(-1)!;
    assert.ok(card.includes("📝") && card.includes("Your go-to closer"), "the note behind the order is shown");
    assert.ok(card.includes(`Not asking ${a.split(" ")[0]}`), "and who was left out, and why");
    assert.ok(p.asked === undefined || p.asked !== a, "the left-out person isn't asked");
    assert.equal(asked, 1, "the notes are applied once per shift");
    void b;
  }

  // Each day's own hours (the Staff sheet's Mon…Sun columns, from 7shifts availability).
  {
    const rows = [{ Name: "Ava Day", Outlet: "Hyde Park", Role: "Barista", Days: "Mon, Tue", From: "6 AM", To: "8 PM", "Max hours": "30", Mon: "6 AM–2 PM", Tue: "2 PM–8 PM", Wed: "", Thu: "", Fri: "", Sat: "", Sun: "" }, { Name: "Ben Plain", Outlet: "Hyde Park", Role: "Barista", Days: "All", From: "6 AM", To: "8 PM", "Max hours": "30", Mon: "", Tue: "", Wed: "", Thu: "", Fri: "", Sat: "", Sun: "" }];
    const { people } = parseStaffSheet(rows, ["Hyde Park"]);
    const [ava, ben] = people;
    const limits = { maxHours: 40, maxDays: 6, minRest: 12, breakAfter: 7.5, breakMinutes: 20, remindBefore: 3, breakPremiumHours: 1 };
    const slot = (date: string, start: number, end: number) => ({ date, outlet: "Hyde Park", role: "barista" as const, start, end });
    // 2026-12-14 is a Monday.
    assert.ok(canWork(ava, slot("2026-12-14", 390, 840), [], limits), "Monday morning is in her hours");
    assert.ok(!canWork(ava, slot("2026-12-14", 840, 1140), [], limits), "Monday afternoon isn't");
    assert.ok(canWork(ava, slot("2026-12-15", 840, 1140), [], limits) && !canWork(ava, slot("2026-12-15", 390, 840), [], limits), "Tuesday is the other way round");
    assert.ok(!ben.hours && canWork(ben, slot("2026-12-16", 840, 1140), [], limits), "empty day columns: Days, From and To alone");
  }

  // B. The invite round is over: one summary for the manager, with the shifts nobody has and a button to fill one.
  {
    const { inviteSummary, fillShift } = await import("../src/lib/moncafe/server/cover");
    const { store, ctx, log, of } = setup();
    ctx.io.dm = async () => 1;
    store.handsOn = { week, only: ["Nora Kim", "Tessa Boyd", "Leo Grant"], chat: "elena" };
    await inviteStaff(store, week, ctx);
    await botTap(store, "Nora Kim", `rsvp:${week}:y`, ctx);
    await botTap(store, "Leo Grant", `skip:${week}:0:all`, ctx);
    const buttons: { text: string; data?: string }[][] = [];
    const io = ctx.io.manager;
    ctx.io.manager = async (chat, h, b) => (b && chat === "elena" && h.includes("Invites done") && buttons.push(...b), io(chat, h, b));
    assert.equal(await inviteSummary(store, week, ctx), 1, "one message, to the demo's manager");
    const msg = log.filter((l) => l.startsWith("[elena]") && l.includes("Invites done")).at(-1)!;
    assert.ok(msg.includes("Said yes:</b> Nora"), "who said yes");
    assert.ok(msg.includes("Covering") && msg.includes("Leo, "), "Leo's shifts being covered");
    assert.ok(msg.includes("No reply:</b> Tessa"), "who hasn't answered");
    assert.ok(!msg.includes("Omar"), "only the demo's people");
    const open = store.weeks[week].shifts.filter((x) => x.outlet === "Hyde Park" && !x.person);
    if (open.length) {
      assert.ok(msg.includes("Nobody has"), "the shifts nobody has");
      const fill = buttons.flat().find((b) => b.data?.startsWith("fill:"));
      if (fill) {
        const [, wk, i] = fill.data!.split(":");
        const said = await fillShift(store, wk, i, ctx);
        assert.ok(said.endsWith("has the shift."), said);
        assert.ok(store.weeks[week].shifts[Number(i)].person && store.weeks[week].shifts[Number(i)].status === "confirmed");
        assert.equal(await fillShift(store, wk, i, ctx), `${store.weeks[week].shifts[Number(i)].person!.split(" ")[0]} already has it.`);
      }
    }
    void of;
    if (show) console.log(msg, "\n\n════════\n");
  }

  // A. Late arrivals: texted at +5, phoned at +15, a no-show at +20 with the whole story; an ETA is one quiet line.
  {
    const { simulateLate, staffReply } = await import("../src/lib/moncafe/server/cover");
    for (const [t, who] of [["Simulate late arrival", null], ["simulate Leo late", "leo"], ["Simulate a no-show for Tessa", "tessa"]] as const) assert.deepEqual(parseManager(t, start), { do: "late", who }, t);
    assert.deepEqual(parseManager("Summary", start), { do: "summary" });
    const fresh = () => {
      const x = setup();
      const dms: { name: string; html: string; buttons?: { text: string; data?: string }[][] }[] = [];
      const calls: string[] = [];
      x.ctx.io.dm = async (name, html, buttons) => (dms.push({ name, html, buttons }), dms.length);
      x.ctx.io.call = async (name) => (calls.push(name), "+1 312 555 0100, ringing");
      return { ...x, dms, calls };
    };
    // Nobody answers.
    {
      const { store, ctx, log, wait, dms, calls } = fresh();
      await simulateLate(store, null, ctx);
      const l = store.lates![0];
      assert.equal(l.person, "Leo Grant", "Leo by default");
      assert.ok(log.some((x) => x.includes("Simulating a late arrival")));
      assert.ok(dms.at(-1)!.name === "Leo Grant" && dms.at(-1)!.buttons!.flat().map((b) => b.data).join() === `eta:${l.id}:10:0,eta:${l.id}:20:0,eta:${l.id}:no:0`);
      assert.ok(!log.some((x) => x.includes("<b>Leo Grant hasn't clocked in")), "the manager isn't bothered yet");
      await wait(61);
      assert.deepEqual(calls, ["Leo Grant"], "+15: phoned");
      assert.equal(l.state, "called");
      await wait(31);
      assert.equal(l.state, "out", "+20: a no-show");
      const p = store.problems.at(-1)!;
      assert.ok(p.who === "Leo Grant" && p.why === "no-show" && p.note!.includes("No reply, so I called"));
      const card = log.filter((x) => x.includes("Leo Grant hasn't clocked in")).at(-1)!;
      assert.ok(card.includes("What happened") && !card.includes("Call Leo first"), "the timeline, not 'call them' again");
      assert.ok(!store.autoChase && log.some((x) => x.includes("Leo Grant hasn't clocked in") && x.includes("Chasing cover for you")), "a simulation chases cover whatever week it is");
      assert.deepEqual(store.lateness!["Leo Grant"].map((x) => x.minutes), [null], "on his record");
      if (show) console.log(card, "\n\n════════\n");
    }
    // On the way: one quiet line, no cover, then in.
    {
      const { store, ctx, log, wait, calls } = fresh();
      await simulateLate(store, "tessa", ctx);
      const l = store.lates![0];
      assert.equal(l.person, "Tessa Boyd");
      const r = await botTap(store, "Tessa Boyd", `eta:${l.id}:10:0`, ctx);
      assert.ok(r.line!.includes("10 min") && l.state === "eta");
      assert.ok(log.at(-1)!.includes("Tessa is running late") && log.at(-1)!.includes("No cover needed"));
      await wait(61);
      assert.equal(l.state, "here");
      assert.ok(calls.length === 0 && !store.problems.length, "nobody called, no cover chased");
      assert.ok(log.at(-1)!.includes(", edit ") && log.at(-1)!.includes("Tessa is in"), "the same line, updated");
      assert.equal((await botTap(store, "Tessa Boyd", `eta:${l.id}:no:0`, ctx)).notice, "Your manager already knows.");
      // Late again: it's on the record.
      store.lateness!["Tessa Boyd"].push({ date: "2026-12-01", minutes: 12 });
      await simulateLate(store, "tessa", ctx);
      await botTap(store, "Tessa Boyd", `eta:${store.lates!.at(-1)!.id}:20:0`, ctx);
      assert.ok(log.at(-1)!.includes("2nd time late in 30 days"), log.at(-1));
    }
    // Can't come, in their own words: cover now.
    {
      const { store, ctx, log, dms } = fresh();
      await simulateLate(store, "nora", ctx);
      assert.equal(await staffReply(store, "Nora Kim", "so sorry, I can't make it today", ctx), true);
      const p = store.problems.at(-1)!;
      assert.ok(p.who === "Nora Kim" && p.why === "cancelled" && p.note!.includes("said they can't come"));
      assert.ok(log.some((x) => x.includes("Nora Kim cancelled")) && dms.at(-1)!.html.includes("cover is being found"));
    }
  }

  console.log("All checks passed.");
}
void withOrg(DEMO_ORG, main);

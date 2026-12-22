// Checks the manager's practice day (lib/moncafe/managerPractice): what's urgent, what each answer changes, and the order's sums.
// Nothing is sent or saved. Run: npx tsx scripts/moncafe-manager-practice-test.ts
import assert from "node:assert/strict";
import { after, casesText, lowRows, managerAct, managerMoment, managerTick, newManager, nextWeek, orderLines, outletRows, outletsNextWeek, outletsToday, practising, stocksFor, suggest, todos, type ManagerAction, type ManagerMoment } from "../src/lib/moncafe/managerPractice";
import { COUNT_ITEMS } from "../src/lib/moncafe/stockList";

function phone(outlets: string[] = []) {
  let now = new Date(2026, 11, 22, 7).getTime();
  let s = newManager("Marcus Reed", outlets, "2026-12-22");
  return {
    get s() { return s; },
    happens: (id: ManagerMoment) => { const r = managerMoment(s, id, new Date((now += 1000))); s = r.state; return r.alert; },
    act: (a: ManagerAction) => void (s = managerAct(s, a, new Date((now += 1000)))),
    wait: (sec: number) => { const r = managerTick(s, (now += sec * 1000)); s = r.state; return r.alerts.map((a) => a.title); },
    todo: () => todos(s, stocksFor(s, [])).map((t) => t.to),
  };
}
const ok = (what: string) => console.log(`✓ ${what}`);

{
  const p = phone(["North"]);
  assert.deepEqual(p.todo(), []);
  assert.equal(practising(p.s), false);
  p.happens("count");
  assert.equal(practising(p.s), false, "a count isn't made-up shifts");
  ok("a new manager has nothing waiting, and no made-up shifts");
}
{
  const p = phone();
  for (const m of ["week", "requests", "delivery", "count", "late"] as const) p.happens(m);
  assert.deepEqual(p.todo(), ["late", "stock", "delivery", "requests", "week"]);
  ok("the most urgent comes first");
}
{
  const p = phone();
  p.happens("week");
  assert.equal(nextWeek(p.s), "Dec 28–Jan 3");
  assert.deepEqual(outletsNextWeek(p.s).filter((o) => o.open).map((o) => [o.name, o.value]), [["Hyde Park", "43 of 44"]]);
  p.act({ do: "ask-fill" });
  p.act({ do: "ask-fill" });
  assert.deepEqual(p.wait(7), ["Finn said yes"], "asked once, answered once");
  assert.ok(outletsNextWeek(p.s).every((o) => !o.open));
  p.act({ do: "invite" });
  assert.deepEqual(p.todo(), []);
  assert.deepEqual(p.wait(11), ["Omar hasn’t answered"]);
  assert.deepEqual(p.todo(), ["replies"]);
  p.act({ do: "omar", how: "cover" });
  assert.deepEqual(p.wait(9), ["Omar’s shifts are covered"]);
  assert.deepEqual(p.todo(), []);
  assert.equal(p.s.log.length, 2);
  ok("next week: fill the shift, invite, find cover");
}
{
  const p = phone();
  p.happens("late");
  assert.deepEqual(p.wait(16), ["Nobody at Hyde Park can cover"]);
  p.act({ do: "late", how: "away" });
  assert.equal(outletsToday(p.s)[0].value, "3 of 4");
  assert.deepEqual(p.wait(8), ["Gia said yes"]);
  assert.equal(outletsToday(p.s)[0].value, "4 of 4");
  for (const how of ["short", "mine"] as const) {
    const q = phone();
    q.happens("late");
    q.act({ do: "late", how });
    assert.deepEqual(q.wait(60), [], "stops asking once the manager has decided");
    assert.deepEqual(q.todo(), []);
  }
  ok("someone is late: cover from another outlet, one short, or by themselves");
}
{
  const p = phone();
  p.happens("requests");
  p.act({ do: "answer", id: "swap", yes: true });
  p.act({ do: "answer", id: "swap", yes: false });
  assert.equal(p.s.requests[0].answer, "yes", "answered once");
  p.act({ do: "answer", id: "off", yes: false });
  assert.deepEqual(p.todo(), []);
  p.happens("delivery");
  p.act({ do: "delivery", send: true });
  assert.deepEqual(p.todo(), []);
  ok("requests and a short delivery");
}
{
  const p = phone();
  p.happens("count");
  const stock = p.s.sample!;
  assert.equal(stock.items.length, COUNT_ITEMS.length);
  const lines = orderLines(stock);
  assert.ok(lines.every((l) => !casesText(l, 2).includes("(")), "no sizes in the unit");
  assert.equal(lines.length, COUNT_ITEMS.length, "every item is found in the list");
  for (const l of lines) {
    const low = l.line.low != null && l.line.count! < l.line.low;
    assert.equal(l.cases > 0, low, l.line.name);
    if (low) {
      assert.ok(after(l, l.cases) >= l.line.low!, `${l.line.name} gets back to its minimum`);
      assert.ok(l.cases === 1 || after(l, l.cases - 1) < l.line.low!, `${l.line.name}: no more than it needs`);
    }
  }
  console.log("  " + lines.filter((l) => l.cases).map((l) => `${l.line.name} ${l.line.count} (min ${l.line.low}) → ${casesText(l, l.cases)} = ${after(l, l.cases)}`).join("; "));
  assert.equal(lines.filter((l) => l.cases).length, 3, "the alert says 3 items are low");
  assert.equal(suggest({ ...stock.items[0], low: 0.5, count: 0 }, 1), 1);
  p.act({ do: "order", stock, cases: {} });
  assert.deepEqual(p.todo(), ["stock"], "an empty order isn't one");
  p.act({ do: "order", stock, cases: { a: 1, b: 0 } });
  assert.deepEqual(p.s.orders[stock.id].cases, { a: 1 });
  assert.deepEqual(p.todo(), []);
  assert.deepEqual(stocksFor(p.s, [{ ...stock, id: "real" }]).map((o) => o.id), ["real"], "a real count replaces the sample");
  const q = phone();
  q.happens("count");
  q.act({ do: "seen", stock: q.s.sample! });
  assert.deepEqual(q.todo(), []);
  assert.deepEqual(todos(q.s, [{ ...q.s.sample!, at: "2026-12-22T20:00:00.000Z" }]).map((t) => t.to), ["stock"], "a correction shows again");
  ok("the order gets low items back to their minimum, and no more");
}
{
  const p = phone(["North", "South", "East"]);
  p.happens("count");
  const now = new Date(2026, 11, 22, 9);
  const base = p.s.sample!;
  const full = { ...base, id: "s", outlet: "South", items: base.items.map((i) => ({ ...i, count: 99 })) };
  const old = { ...full, id: "e", outlet: "East", at: new Date(2026, 11, 20, 9).toISOString() };
  const all = [full, base, old];
  assert.deepEqual(outletRows(p.s, all, now).map((o) => [o.name, o.today, o.low]), [["North", true, 3], ["East", false, 0], ["South", true, 0]], "a problem first, then not counted");
  assert.deepEqual(outletRows(p.s, [], now).map((o) => o.stock), [null, null, null]);
  assert.deepEqual(todos(p.s, all).map((t) => t.outlet), ["North"], "nothing low: nothing to decide");
  assert.deepEqual(lowRows(p.s, all).map((r) => r.line.name), ["Ground pork", "Raw chicken breast", "Tofu"], "the emptiest first");
  const pork = base.items.find((i) => i.name === "Ground pork")!.key;
  p.act({ do: "order", stock: base, cases: { [pork]: 1 } });
  assert.deepEqual(lowRows(p.s, all).map((r) => [r.line.name, r.ordered]), [["Raw chicken breast", false], ["Tofu", false], ["Ground pork", true]]);
  ok("Today: every outlet's count, and what's low everywhere");
}
console.log("PASS");

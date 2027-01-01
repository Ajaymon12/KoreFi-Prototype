// The real schedule on a manager's phone (lib/moncafe/server/managerShifts): only their outlets, and their taps.
// Made-up staff and a fake Telegram: nothing is sent or saved.
//   npx tsx scripts/moncafe-manager-shifts-test.ts
import assert from "node:assert/strict";
import { refOf, shiftTodos, type ManagerShiftAction } from "../src/lib/moncafe/managerShifts";
import { emptyStore, saveWeek, type Ctx, type Store } from "../src/lib/moncafe/server/cover";
import { STARTER } from "../src/lib/moncafe/server/knowledge";
import { actionFrom, managerDoes, managerView } from "../src/lib/moncafe/server/managerShifts";
import { buildSchedule } from "../src/lib/moncafe/server/schedule";

const names = STARTER.outlets.map((o) => o.name);
const [here, there] = names;
const roles = ["Shift lead", "Barista", "Barista", "Barista", "Kitchen", "Kitchen", "Cashier", "Cashier"];
async function main() {
  const { ROLES } = await import("../src/lib/moncafe/knowledge");
  const all = Object.values(ROLES);
  const rows = names.flatMap((Outlet, o) => Array.from({ length: 14 }, (_, i) => ({ Name: `P${o}x${i} Test`, Outlet, Role: all[i % all.length] ?? roles[0], Days: "Mon-Sun", From: "6 AM", To: "10 PM", "Max hours": "40", Phone: `+1555010${o}${String(i).padStart(2, "0")}` })));
  const costs = { food: { mode: "pct", value: 30 }, staff: { mode: "pct", value: 30 } } as const;
  const now = new Date(2026, 11, 4, 12);
  const built = buildSchedule(rows, STARTER, costs, { week: "next", now });
  const week = built.weekStart;
  const setup = () => {
    const store: Store = emptyStore();
    saveWeek(store, structuredClone(built));
    for (const p of store.weeks[week].people) store.members[p.name] = 1;
    const log: string[] = [];
    const ctx: Ctx = { knowledge: STARTER, bots: new Map(), now, chat: "owner", chatFor: () => "owner", outlets: [here], io: { manager: async (_c, h) => log.push(h), editManager: async () => {}, group: async (h) => void log.push(h), staff: async (_p, h) => void log.push(h) } };
    const view = (outlets = [here], at = now) => managerView(store, outlets, { knowledge: STARTER, bots: ctx.bots, now: at, canSend: true });
    return { store, ctx, log, view, does: (a: Exclude<ManagerShiftAction, { do: "build" }>) => managerDoes(store, a, ctx) };
  };

  // Only their outlets, everywhere.
  const t = setup();
  const v = t.view();
  assert.deepEqual(v.weeks.map((w) => [w.when, w.outlets.map((o) => o.name)]), [["next", [here]]]);
  assert.ok(v.weeks[0].shifts.length && v.weeks[0].shifts.every((s) => s.outlet === here) && v.gaps.every((g) => g.shift.outlet === here));
  assert.ok(v.weeks[0].toInvite.length && v.weeks[0].toInvite.every((n) => n.startsWith("P0x")));
  assert.deepEqual(t.view([]).weeks[0].outlets.map((o) => o.name), names, "every outlet");
  assert.deepEqual(t.view(["Elsewhere"]).weeks, []);
  assert.ok(shiftTodos(v).some((x) => x.open.at === "invite"));

  // Inviting: their staff and nobody else's.
  await t.does({ do: "invite", week });
  assert.ok(t.log.length && t.store.weeks[week].shifts.filter((s) => s.person).every((s) => (s.outlet === here ? s.status === "waiting" : s.status !== "waiting")), t.log[0]);
  assert.deepEqual(t.view().weeks[0].toInvite, []);
  assert.ok(!shiftTodos(t.view()).some((x) => x.open.at === "invite"), "nothing left to send");

  // Somebody can't work: a gap, with people to choose from; then asked.
  const s = t.store.weeks[week].shifts.find((x) => x.outlet === here && x.person)!;
  const before = t.view().gaps.length;
  await t.does({ do: "out", week, shift: refOf(s) });
  const gap = t.view().gaps.find((g) => g.shift.person === s.person && g.shift.date === s.date)!;
  assert.ok(gap && t.view().gaps.length === before + 1);
  assert.ok(gap.options.length, "somebody can cover");
  const who = gap.options.find((o) => o.name.startsWith("P0x"))!.name;
  await t.does({ do: "take", week, shift: gap.shift, name: who });
  const asked = t.view().gaps.find((g) => g.shift.person === s.person && g.shift.date === s.date);
  assert.ok(!asked || (asked.state === "asked" && asked.asking === who), JSON.stringify(asked)?.slice(0, 200));
  assert.ok(!shiftTodos(t.view()).some((x) => x.open.at === "gap" && x.open.gap.shift.person === s.person && x.open.gap.shift.date === s.date), "KoreFi is waiting, so it isn't theirs to do");

  // Another manager's outlet: refused, and nothing changes or is sent.
  const other = t.store.weeks[week].shifts.find((x) => x.outlet === there && x.person)!;
  const [saved, sent] = [JSON.stringify(t.store), t.log.length];
  for (const a of [{ do: "out", week, shift: refOf(other) }, { do: "take", week, shift: refOf(other), name: who }, { do: "mine", week, shift: refOf(other) }] as Parameters<typeof t.does>[0][]) assert.match(await t.does(a), /Another manager/, a.do);
  t.store.dayOffs.push({ id: "d1", person: other.person!, date: other.date, state: "open" } as never);
  assert.deepEqual(t.view().asks, []);
  assert.equal(t.view([there]).asks[0].id, "d1");
  assert.match(await t.does({ do: "answer", kind: "off", id: "d1", yes: true }), /Another manager/);
  t.store.dayOffs.pop();
  assert.deepEqual([JSON.stringify(t.store), t.log.length], [saved, sent]);

  // A day off at theirs: answered once.
  const off = t.store.weeks[week].shifts.find((x) => x.outlet === here && x.person && x.person !== s.person && x.person !== who)!;
  t.store.dayOffs.push({ id: "d2", person: off.person!, date: off.date, state: "open" } as never);
  assert.ok(shiftTodos(t.view()).some((x) => x.open.at === "asks"));
  await t.does({ do: "answer", kind: "off", id: "d2", yes: false });
  assert.deepEqual(t.view().asks, []);

  // A schedule that's over shows as the last one, not as now.
  const later = t.view([here], new Date(2027, 0, 20, 12));
  assert.deepEqual([later.weeks, later.gaps, later.last], [[], [], built.weekLabel]);
  assert.deepEqual(managerView(emptyStore(), [here], { knowledge: STARTER, bots: new Map(), now, canSend: false }), { weeks: [], lates: [], gaps: [], asks: [], canSend: false, last: undefined });

  // What the phone sends is checked.
  const shift = refOf(s);
  assert.deepEqual(actionFrom({ do: "take", week, shift: { ...shift, extra: 1 }, name: who, more: 2 }), { do: "take", week, shift, name: who });
  for (const bad of [null, "x", {}, { do: "delete", week, shift }, { do: "out", week }, { do: "take", week, shift }, { do: "answer", kind: "off", id: "d" }, { do: "answer", kind: "x", id: "d", yes: true }, { do: "out", week: "x".repeat(99), shift }]) assert.equal(actionFrom(bad), null, JSON.stringify(bad));
  console.log("✓ a manager's shifts: their outlets, invites, cover, requests, and what the phone may send");
}
main().catch((e) => (console.error(e), process.exit(1)));

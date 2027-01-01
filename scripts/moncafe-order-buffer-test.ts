// The order above the buffer: delivery days, the restaurant's own day, and never ordering twice what's on its way.
//   npx tsx scripts/moncafe-order-buffer-test.ts
import assert from "node:assert/strict";
import { arrivesOn, dayAt, deliveryIn, deliveryText } from "../src/lib/moncafe/delivery";
import { needsOrder, orderLines, whyText } from "../src/lib/moncafe/managerPractice";
import type { StockCount } from "../src/lib/moncafe/server/inventory";
import { withCount, withOrder, withTerms } from "../src/lib/moncafe/server/stock";
import { COUNT_ITEMS } from "../src/lib/moncafe/stockList";

for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k];
const SJ = "SJ Distributor";
const tz = "America/Chicago";

// 2026-12-28 is a Monday.
const on = (days: number[], notice: number, day = "2026-12-28") => arrivesOn({ days, notice }, day);
assert.equal(on([], 2), "2026-12-30");
assert.equal(on([], 0), "2026-12-28");
assert.equal(on([2, 5], 1), "2026-12-29", "Monday for Tuesday");
assert.equal(on([2, 5], 2), "2027-01-01", "too late for Tuesday, so Friday, over New Year");
assert.equal(on([1], 1), "2027-01-04", "only Mondays: next week");
assert.equal(dayAt(new Date("2026-12-29T04:00:00Z"), tz), "2026-12-28", "10 PM in Chicago is still Monday");
assert.equal(deliveryText({ days: [5, 2], notice: 1 }), "Delivers Tue and Fri, ordered at least 1 day before");
assert.equal(deliveryText({ days: [], notice: 2 }), "Delivers any day, 2 days after ordering");
for (const bad of [null, {}, { days: [7], notice: 1 }, { days: [1], notice: -1 }, { days: [1], notice: 1.5 }, { days: [1], notice: 15 }, { days: "1", notice: 1 }]) assert.equal(deliveryIn(bad), null);
assert.deepEqual(deliveryIn({ days: [5, 2, 5], notice: 1 }), { days: [2, 5], notice: 1 });

const thigh = COUNT_ITEMS.find((i) => i.name === "Raw chicken thigh")!;
const count = (id: string, n: number) => ({ id, outlet: "Hyde Park", person: "Nora Kim", items: COUNT_ITEMS, counts: { [thigh.key]: n } }) as unknown as StockCount;
const terms = (days: number[], notice: number) => ({ prices: {}, deliveries: { [SJ]: { days, notice } } });
const line = (o: Parameters<typeof orderLines>[0]) => orderLines(o).find((l) => l.line.key === thigh.key)!;

// Monday's count, 12 bags: not low, and an order all the same.
const mon = new Date("2026-12-28T15:00:00Z");
const first = withCount(null, count("mon", 12), "Nora Kim", mon.toISOString());
const read = withTerms(first, terms([], 2), tz, mon);
assert.deepEqual([line(read).cases, line(read).days, line(read).on], [4, 2, "2026-12-30"]);
assert.equal(whyText(line(read)), "Uses about 8.8 a day, arrives Wed, Dec 30. May run out before then");
assert.equal(line(withTerms(first, terms([5], 1), tz, mon)).days, 4, "Fridays only: 4 days to cover");
assert.equal(line(withTerms(first, terms([5], 1), tz, mon)).cases, 8, "8.8 × 4 + 8 − 12 = 31.2");
// Approved a day later: a day more was used, and it comes a day later.
assert.equal(line(withTerms(first, terms([], 2), tz, new Date("2026-12-29T15:00:00Z"))).days, 3);
assert.equal(line(withTerms(first, terms([], 2), tz, new Date("2027-01-20T15:00:00Z"))).days, 5, "an old count doesn't grow the order for ever");

const ordered = withOrder(first, { id: "mon", at: first.at, cases: { [thigh.key]: 4 }, arrives: () => "2026-12-30" }, "Ajay", mon.toISOString());
assert.equal(ordered.order!.arrives, "2026-12-30");
assert.equal(line(withTerms(ordered, terms([], 2), tz, mon)).line.coming, undefined, "its own order isn't taken off");
const at = (iso: string, id: string, n: number, was = ordered) => {
  const now = new Date(iso);
  const o = withCount(was, count(id, n), "Nora Kim", now.toISOString());
  return { o, l: line(withTerms(o, terms([], 2), tz, now)) };
};
// Tuesday, 3 left: 16 are on their way. 8.8 × 2 + 8 − 3 − 16 = 6.6.
const tue = at("2026-12-29T15:00:00Z", "tue", 3);
assert.deepEqual([tue.l.line.coming, tue.l.cases], [16, 2]);
assert.match(whyText(tue.l), /16 already on the way/);
assert.equal(at("2026-12-30T15:00:00Z", "wed", 3).l.line.coming, 16, "due today: it may not be here yet");
assert.equal(at("2026-12-31T15:00:00Z", "thu", 30).l.line.coming, undefined, "due yesterday: it's in the count");
// Two orders at once are both on their way, and old ones are let go.
const both = withOrder(tue.o, { id: "tue", at: tue.o.at, cases: { [thigh.key]: 2 }, arrives: () => "2026-12-31" }, "Ajay", "2026-12-29T16:00:00Z");
assert.equal(at("2026-12-30T15:00:00Z", "wed", 1, both).l.line.coming, 24);
const later = withOrder(at("2027-01-15T15:00:00Z", "jan", 0, both).o, { id: "jan", at: new Date("2027-01-15T15:00:00Z").toISOString(), cases: { [thigh.key]: 1 } }, "Ajay", "2027-01-15T16:00:00Z");
assert.equal(later.coming!.length, 1);
assert.equal(needsOrder(withTerms(withCount(null, count("full", 50), "Nora Kim", mon.toISOString()), terms([], 2), tz, mon)), false);
console.log("Order above the buffer: all passed");

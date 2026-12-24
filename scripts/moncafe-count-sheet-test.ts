// The stock count's Google Sheet, counts and approvals (server/countSheet), against a pretend Sheets writer: nothing real is written.
//   npx tsx scripts/moncafe-count-sheet-test.ts
import assert from "node:assert/strict";
import { approvalsTab, countTab, describe, finalCountSheet, updateCountSheet } from "../src/lib/moncafe/server/countSheet";
import type { StockCount } from "../src/lib/moncafe/server/inventory";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";
import { orderLines, todos, newManager, withOrders } from "../src/lib/moncafe/managerPractice";
import { orderOf } from "../src/lib/moncafe/stock";
import { draftMessage, messageIn, money, priceOf } from "../src/lib/moncafe/orderMessage";
import { supplierEmails } from "../src/lib/moncafe/supplierEmail";
import { approveOrder, shareCount, withCount, withOrder } from "../src/lib/moncafe/server/stock";
import { COUNT_ITEMS } from "../src/lib/moncafe/stockList";

for (const k of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "MONCAFE_COUNT_SHEET"]) delete process.env[k];
const [a, b, c] = COUNT_ITEMS;
const count = (id: string, counts: Record<string, number>, na = {}) => ({ id, outlet: "Hyde Park", person: "Nora Kim", items: COUNT_ITEMS, counts, na }) as unknown as StockCount;

async function main() {
  const first = withCount(null, count("1", { [a.key]: 3, [b.key]: 2.5 }), "Nora Kim", "2026-12-23T15:00:00.000Z");
  const now = withCount(first, count("2", { [a.key]: 0 }, { [c.key]: true }), "Omar Haddad", "2026-12-24T15:05:00.000Z");
  const { rows } = countTab(now, "America/Chicago");
  assert.equal(rows.length, 3 + COUNT_ITEMS.length);
  assert.deepEqual([rows[0][0], rows[2][7]], ["Hyde Park, counted by Omar Haddad on Dec 24, 2026, 9:05 AM, Chicago time", "Counted on (Chicago time)"]);
  const row = (name: string) => rows.find((r) => r[1] === name)!;
  assert.deepEqual([row(a.name)[3], row(a.name)[6], row(a.name)[7]], [0, "Omar Haddad", "Dec 24, 2026, 9:05 AM"], "zero is a count");
  assert.deepEqual([row(b.name)[3], row(b.name)[6], row(b.name)[7]], [2.5, "", "Dec 23, 2026, 9:00 AM"], "left out: the older number, with its own day");
  const placesSeen = rows.slice(3).map((r) => r[0]);
  assert.equal(new Set(placesSeen).size, placesSeen.filter((p, i) => p !== placesSeen[i - 1]).length, "each place is one block");
  assert.equal(row(c.name)[3], "Not today");
  assert.equal(row(COUNT_ITEMS[3].name)[3], "Not counted");
  // 2.5 of a case of 12 at $96.
  assert.deepEqual([row(b.name)[2], row(b.name)[5], row(a.name)[5], row(c.name)[5]], ["Unit of 1000 g, case of 12", "$20.00", "$0.00", ""]);

  let sent: { id: string; tabs: { tab: string; rows: unknown[][] }[] } | null = null;
  let ok = true;
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    assert.equal(url, "https://writer.test/exec");
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify(ok ? { ok: true } : { ok: false, error: "no access" }));
  }) as never;
  console.error = () => {};
  process.env.MONCAFE_SHEETS_WEBHOOK = "https://writer.test/exec";
  const update = () => withOrg(DEMO_ORG, () => updateCountSheet("Hyde Park"));
  assert.equal(await update(), "off");
  assert.equal(sent, null, "no link: nothing is written, least of all to another sheet");
  process.env.MONCAFE_COUNT_SHEET = "https://docs.google.com/spreadsheets/d/1TestSheetTestSheetTestSheetTestSheetTest/edit";
  await withOrg(DEMO_ORG, () => shareCount(count("3", { [a.key]: 7 }), "Nora Kim", new Date()));
  await withOrg(DEMO_ORG, () => shareCount({ ...count("7", { [a.key]: 4 }), outlet: "71st & Western" }, "Finn York", new Date()));
  assert.equal(await update(), "updated");
  assert.equal(sent!.id, "1TestSheetTestSheetTestSheetTestSheetTest");
  assert.deepEqual(sent!.tabs.map((t) => t.tab), ["Manager approvals", "Hyde Park"], "the other outlet's tab is left alone");
  assert.equal(sent!.tabs[0].rows.length, 1, "nothing approved yet");
  assert.equal(sent!.tabs[1].rows.find((r) => r[1] === a.name)![3], 7);

  // Final but not shared: only the outlet's tab, saying so, and the stock stays as it was.
  assert.equal(await withOrg(DEMO_ORG, () => finalCountSheet(count("8", { [a.key]: 2 }), "Vimal", new Date())), "updated");
  assert.deepEqual(sent!.tabs.map((x) => x.tab), ["Hyde Park"]);
  assert.match(String(sent!.tabs[0].rows[0][0]), /counted by Vimal .* Not shared with the manager yet$/);
  assert.equal(sent!.tabs[0].rows.find((r) => r[1] === a.name)![3], 2);
  await update();
  assert.equal(sent!.tabs[1].rows.find((r) => r[1] === a.name)![3], 7);

  // The manager's approval.
  const low = withCount(null, count("4", { [a.key]: 0, [b.key]: 0 }), "Nora Kim", "2026-12-24T15:00:00.000Z");
  const want = { id: low.id, at: low.at, cases: { [a.key]: 2, [b.key]: 0 } };
  const done = withOrder(low, want, "Ajay", "2026-12-24T16:00:00.000Z");
  const l = orderLines(low).find((x) => x.line.key === a.key)!;
  assert.deepEqual(approvalsTab([done], "America/Chicago").rows.slice(1), [["Hyde Park", a.name, describe(a.name), 0, l.line.low ?? "", orderOf(done)!.lines[0].amount, money(priceOf({ name: a.name })!), money(priceOf({ name: a.name })! * 2), l.supplier, "Ajay", "Dec 24, 2026, 10:00 AM"], ["Hyde Park", "Order total", "", "", "", "", "", money(priceOf({ name: a.name })! * 2), "", "", ""]]);
  assert.equal(withOrder(done, { ...want, cases: { [a.key]: 9 } }, "Tessa", "2026-12-24T17:00:00.000Z"), done, "the first approval stays");
  for (const bad of [{ ...want, id: "old" }, { ...want, at: "old" }, { ...want, cases: {} }, { ...want, cases: { [a.key]: 1.5 } }, { ...want, cases: { [a.key]: -1 } }, { ...want, cases: { [a.key]: 100 } }]) assert.throws(() => withOrder(low, bad, "Ajay", low.at));
  // A saved price is the one it's approved at, and stays.
  const dear = withOrder(low, { ...want, prices: { [a.name]: 10.5 } }, "Ajay", "2026-12-24T16:00:00.000Z");
  assert.deepEqual(approvalsTab([dear], "America/Chicago").rows.slice(1).map((r) => [r[6], r[7]]), [["$10.50", "$21.00"], ["", "$21.00"]]);
  // The message the manager checked goes with the order, and is what the supplier reads.
  const draft = draftMessage({ outlet: "Hyde Park", restaurant: "Mon’ Cafe", supplier: l.supplier, by: "Ajay", lines: [{ item: l, n: 2 }], date: new Date("2026-12-24T16:00:00.000Z") });
  assert.ok(draft.text.includes(`Order total: ${money(priceOf(l.line)! * 2)}`), draft.text);
  const worded = withOrder(low, { ...want, message: { subject: draft.subject, text: "Back door, please." } }, "Ajay", "2026-12-24T16:00:00.000Z");
  assert.equal(supplierEmails("Hyde Park", worded.order!, "Mon’ Cafe")[0].text, "Back door, please.");
  assert.equal(supplierEmails("Hyde Park", done.order!, "Mon’ Cafe")[0].text, undefined, "an older approval still reads as before");
  assert.ok(orderLines(low).every((x) => priceOf(x.line) != null), "every item has a price");
  assert.deepEqual(messageIn({ subject: " Order\n1 ", text: " Hi " }), { subject: "Order 1", text: "Hi" });
  for (const bad of [null, {}, { subject: "", text: "x" }, { subject: "x", text: " " }, { subject: "x", text: "y".repeat(4001) }, { subject: 1, text: "x" }]) assert.equal(messageIn(bad), null);
  const next = withCount(done, count("5", { [a.key]: 0 }), "Omar Haddad", "2026-12-25T15:00:00.000Z");
  assert.equal(orderOf(next), undefined, "a new count needs its own approval");
  assert.equal(next.order!.by, "Ajay", "the last approval is kept until then");
  const s = newManager("Ajay", ["Hyde Park"], "2026-12-24");
  const before = todos(withOrders({ ...s, orders: { "4": { at: 1, cases: { [a.key]: 1 } } } }, [low]), [low]).length;
  assert.equal(before, low.items.some((i) => i.low != null && i.count === 0) ? 1 : 0, "an old practice approval of a real count doesn't hide it");
  assert.equal(todos(withOrders(s, [done]), [done]).length, 0);
  await withOrg(DEMO_ORG, async () => {
    const o = await shareCount(count("6", { [a.key]: 0 }), "Nora Kim", new Date());
    await approveOrder("Hyde Park", { id: o.id, at: o.at, cases: { [a.key]: 3 } }, "Ajay", new Date());
  });
  assert.equal(await update(), "updated");
  assert.equal(sent!.tabs[0].rows.length, 3, "the item and the total");
  ok = false;
  assert.equal(await update(), "failed");
  assert.equal(await withOrg({ id: "other", name: "Other" }, () => updateCountSheet("Hyde Park")), "off", "another restaurant");
  console.log("Count sheet: all passed");
}
void main();

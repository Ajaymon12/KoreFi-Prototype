// The stock count's Google Sheet, counts and approvals (server/countSheet), against a pretend Sheets writer: nothing real is written.
//   npx tsx scripts/moncafe-count-sheet-test.ts
import assert from "node:assert/strict";
import { approvalsTab, countTab, describe, emptyCountSheet, finalCountSheet, liveCountSheet, updateCountSheet } from "../src/lib/moncafe/server/countSheet";
import { liveSheet } from "../src/components/moncafe/mobile/liveSheet";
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

/** What the phone sends while they count. */
async function phoneSide() {
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const at = (state: string, n: number | null) => ({ state, items: [{ key: "a", count: n }] }) as never;
  const posts: string[] = [];
  let landed = 0;
  let answer: "updated" | "off" | null = "updated";
  const live = liveSheet(async (s) => {
    posts.push(s);
    await rest(60);
    landed++;
    if (!answer) throw new Error("no signal");
    return answer;
  }, 20);
  live.note(at("start", null));
  await rest(40);
  assert.deepEqual(posts, [], "nothing counted: the sheet is left alone");
  live.note(at("s1", 1));
  live.note(at("s2", 2));
  await rest(40);
  live.note(at("s3", 3));
  live.note(at("s4", 4));
  assert.deepEqual(posts, ["s2"], "said close together: one write, and never two at once");
  await rest(150);
  assert.deepEqual(posts, ["s2", "s4"]);
  live.note(at("s5", 4));
  await rest(40);
  assert.equal(posts.length, 2, "the same numbers aren't written again");
  live.note(at("s6", 6));
  await rest(35);
  live.note(at("s7", 7));
  await live.stop();
  assert.equal(landed, 3, "a write on its way has landed before the final one starts");
  await rest(120);
  assert.deepEqual(posts, ["s2", "s4", "s6"], "and nothing is written after it");
  answer = null;
  live.note(at("s8", 8));
  await rest(100);
  live.note(at("s9", 9));
  answer = "off";
  await rest(120);
  live.note(at("s10", 10));
  await rest(60);
  assert.deepEqual(posts.slice(3), ["s8", "s9"], "a failure is tried again with the next number; off stops it");
}

async function main() {
  const first = withCount(null, count("1", { [a.key]: 3, [b.key]: 2.5 }), "Nora Kim", "2026-12-23T15:00:00.000Z");
  const now = withCount(first, count("2", { [a.key]: 0 }, { [c.key]: true }), "Omar Haddad", "2026-12-24T15:05:00.000Z");
  const { rows } = countTab(now, "America/Chicago");
  assert.equal(rows.length, 3 + COUNT_ITEMS.length);
  assert.deepEqual([rows[0][0], rows[2][6]], ["Hyde Park, counted by Omar Haddad on Dec 24, 2026, 9:05 AM, Chicago time", "Counted on (Chicago time)"]);
  const row = (name: string) => rows.find((r) => r[1] === name)!;
  assert.deepEqual([row(a.name)[3], row(a.name)[5], row(a.name)[6]], [0, "Omar Haddad", "Dec 24, 2026, 9:05 AM"], "zero is a count");
  assert.deepEqual([row(b.name)[3], row(b.name)[5], row(b.name)[6]], [2.5, "", "Dec 23, 2026, 9:00 AM"], "left out: the older number, with its own day");
  const placesSeen = rows.slice(3).map((r) => r[0]);
  assert.equal(new Set(placesSeen).size, placesSeen.filter((p, i) => p !== placesSeen[i - 1]).length, "each place is one block");
  assert.equal(row(c.name)[3], "Not today");
  assert.equal(row(COUNT_ITEMS[3].name)[3], "Not counted");
  assert.equal(row(b.name)[2], "Unit of 1000 g, case of 12");
  assert.ok(!/amount|price|\$/i.test(JSON.stringify(rows)), "money is only on the manager's tab");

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
  assert.ok(sent!.tabs[0].rows.slice(1).every((r) => !r[7] && !r[9]), "nothing approved yet");
  assert.equal(sent!.tabs[1].rows.find((r) => r[1] === a.name)![3], 7);

  // Still counting: only the outlet's tab, with what's said so far, and the stock stays as it was.
  const going = () => withOrg(DEMO_ORG, () => liveCountSheet(count("9", { [a.key]: 5 }), "Vimal", new Date()));
  assert.equal(await going(), "updated");
  assert.deepEqual(sent!.tabs.map((x) => x.tab), ["Hyde Park"]);
  assert.equal(sent!.tabs[0].rows[0][0], "Hyde Park, counting now, by Vimal");
  assert.deepEqual([a, b].map((i) => sent!.tabs[0].rows.find((r) => r[1] === i.name)![3]), [5, "Not counted"]);
  process.env.MONCAFE_LIVE_SHEET = "off";
  sent = null;
  assert.deepEqual([await going(), sent], ["off", null]);
  delete process.env.MONCAFE_LIVE_SHEET;
  await phoneSide();

  // Final but not shared: both tabs say so, and the stock stays as it was.
  assert.equal(await withOrg(DEMO_ORG, () => finalCountSheet(count("8", { [a.key]: 2 }), "Vimal", new Date())), "updated");
  assert.deepEqual(sent!.tabs.map((x) => x.tab), ["Manager approvals", "Hyde Park"]);
  assert.match(String(sent!.tabs[1].rows[0][0]), /counted by Vimal .* Not shared with the manager yet$/);
  assert.equal(sent!.tabs[1].rows.find((r) => r[1] === a.name)![3], 2);
  await update();
  assert.equal(sent!.tabs[1].rows.find((r) => r[1] === a.name)![3], 7);

  // The manager's approval.
  const low = withCount(null, count("4", { [a.key]: 0, [b.key]: 0 }), "Nora Kim", "2026-12-24T15:00:00.000Z");
  const want = { id: low.id, at: low.at, cases: { [a.key]: 2, [b.key]: 0 } };
  const done = withOrder(low, want, "Ajay", "2026-12-24T16:00:00.000Z");
  const l = orderLines(low).find((x) => x.line.key === a.key)!;
  const tab = (o: typeof low, un = "") => approvalsTab([o], "America/Chicago", un).rows.slice(1);
  const on = (rs: ReturnType<typeof tab>, name: string) => rs.find((r) => r[1] === name)!;
  const each = priceOf({ name: a.name })!;
  assert.deepEqual(on(tab(done), a.name), ["Hyde Park", a.name, describe(a.name), 0, l.line.low ?? "", orderOf(done)!.lines[0].amount, money(each), money(each * 2), l.supplier, "Ajay", "Dec 24, 2026, 10:00 AM"]);
  assert.equal(on(tab(done), "Order total")[7], money(each * 2));
  // Whatever happens, the rows and what doesn't change stay: only the count, the order, its amount and the approval do.
  const fixed = (rs: ReturnType<typeof tab>) => rs.map((r) => [0, 1, 2, 4, 6, 8].map((k) => r[k]));
  assert.deepEqual(fixed(tab(done)), fixed(tab(low)));
  assert.equal(tab(low).length, COUNT_ITEMS.length + 1);
  assert.equal(withOrder(done, { ...want, cases: { [a.key]: 9 } }, "Tessa", "2026-12-24T17:00:00.000Z"), done, "the first approval stays");
  for (const bad of [{ ...want, id: "old" }, { ...want, at: "old" }, { ...want, cases: {} }, { ...want, cases: { [a.key]: 1.5 } }, { ...want, cases: { [a.key]: -1 } }, { ...want, cases: { [a.key]: 100 } }]) assert.throws(() => withOrder(low, bad, "Ajay", low.at));
  // A saved price is the one it's approved at, and stays.
  const dear = withOrder(low, { ...want, prices: { [a.name]: 10.5 } }, "Ajay", "2026-12-24T16:00:00.000Z");
  assert.deepEqual([on(tab(dear), a.name), on(tab(dear), "Order total")].map((r) => [r[6], r[7]]), [["$10.50", "$21.00"], ["", "$21.00"]]);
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
  // The sheet follows the latest count: the older approval is gone from it, and what's low waits.
  const after = tab(next);
  assert.ok(!JSON.stringify(after).includes("Ajay") && after.every((r) => r[7] === ""));
  assert.equal(on(after, a.name)[3], 0);
  assert.match(String(on(after, a.name)[5]), /^Waiting for approval \(.+ suggested\)$/);
  assert.match(String(on(tab(next, "Hyde Park"), a.name)[5]), /^Not shared with the manager yet/);
  const s = newManager("Ajay", ["Hyde Park"], "2026-12-24");
  const before = todos(withOrders({ ...s, orders: { "4": { at: 1, cases: { [a.key]: 1 } } } }, [low]), [low]).length;
  assert.equal(before, low.items.some((i) => i.low != null && i.count === 0) ? 1 : 0, "an old practice approval of a real count doesn't hide it");
  assert.equal(todos(withOrders(s, [done]), [done]).length, 0);
  await withOrg(DEMO_ORG, async () => {
    const o = await shareCount(count("6", { [a.key]: 0 }), "Nora Kim", new Date());
    await approveOrder("Hyde Park", { id: o.id, at: o.at, cases: { [a.key]: 3 } }, "Ajay", new Date());
  });
  assert.equal(await update(), "updated");
  const full = sent!.tabs;
  assert.deepEqual(full[0].rows.filter((r) => r[0] === "Hyde Park" && r[7]).map((r) => r[1]), [a.name, "Order total"]);
  // Starting again: Hyde Park goes from the stock and the sheet, and the other outlet stays.
  const { clearStock, stockNow } = await import("../src/lib/moncafe/server/stock");
  assert.equal(await withOrg(DEMO_ORG, () => emptyCountSheet(["Hyde Park"])), "updated");
  assert.deepEqual(await withOrg(DEMO_ORG, () => clearStock(["Hyde Park", "Gurnee"])), ["Hyde Park"]);
  assert.deepEqual(sent!.tabs.map((t) => t.tab), ["Manager approvals", "Hyde Park"]);
  // Only what a count or an approval fills in is empty; the items and the rest are as they were.
  const but = (rs: unknown[][], cols: number[]) => rs.slice(1).map((r) => r.map((v, k) => (cols.includes(k) ? "" : v)));
  assert.deepEqual(sent!.tabs[1].rows.slice(1), but(full[1].rows, [3, 5, 6]).map((r, k) => (k === 1 ? full[1].rows[2] : r)));
  assert.equal(sent!.tabs[1].rows[0][0], "Hyde Park, no count yet");
  const here = (rs: unknown[][]) => rs.filter((r) => r[0] === "Hyde Park");
  assert.deepEqual(here(sent!.tabs[0].rows), but([[], ...here(full[0].rows)], [3, 5, 7, 9, 10]));
  assert.deepEqual((await withOrg(DEMO_ORG, () => stockNow([]))).map((s) => s.outlet), ["71st & Western"]);
  ok = false;
  assert.equal(await update(), "failed");
  assert.equal(await withOrg({ id: "other", name: "Other" }, () => updateCountSheet("Hyde Park")), "off", "another restaurant");
  console.log("Count sheet: all passed");
}
void main();

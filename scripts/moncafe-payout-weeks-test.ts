// The Payout check dashboard's figures for any weeks, apps and outlets (server/payouts → payoutWeeks). No network.
//   npx tsx scripts/moncafe-payout-weeks-test.ts
import { APPS } from "../src/lib/moncafe/server/orders";
import { MONCAFE_OUTLETS, weekCharges } from "../src/lib/moncafe/server/data";
import { payoutCheck, payoutWeeks, uploadsOf } from "../src/lib/moncafe/server/payouts";
import { fromTemplate, type BoardSpec } from "../src/lib/moncafe/boards";
import { changeTool, payoutAnswer } from "../src/lib/moncafe/server/boards";
import { DAY, isoDay, lastWeekMonday } from "../src/lib/moncafe/time";

let failed = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? "✓" : "✗"} ${name}${pass ? "" : `  got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};
const now = new Date("2026-12-31T16:00:00Z"); // Thursday, 10 AM in Chicago
const last = lastWeekMonday(now);
const w = (back: number) => isoDay(last - back * 7 * DAY);
const near = (a: number, b: number, by = 0.05) => Math.abs(a - b) <= by;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

const one = payoutWeeks({ from: w(0), to: w(0) }, now);
const run = payoutCheck(now);
ok("last week is Dec 21–27", one.label === "Dec 21–27", one.label);
ok("every report is in on Thursday", one.uploads.every((u) => !u.missing.length), one.uploads);
ok("paid, sales and fees are the agent's own", (["sales", "commission", "promotions", "ads", "errorCharges", "paid"] as const).every((k) => near(one.totals![k], run.totals[k])), [one.totals, run.totals]);
ok("orders checked and to check are the agent's own", sum(one.byApp.map((a) => a.checked)) === run.orders.checked && one.orders.length === run.orders.toCheck, [one.byApp, run.orders]);
ok("per-app to check adds up to the list", sum(one.byApp.map((a) => a.toCheck)) === one.orders.length);
ok("sales less fees is what was paid", one.byApp.every(({ money: m }) => near(m!.sales - m!.commission - m!.promotions - m!.ads - m!.errorCharges, m!.paid)));
ok("every charge belongs to a known outlet", weekCharges(0, last).every((c) => MONCAFE_OUTLETS.includes(c.outlet)), [...new Set(weekCharges(0, last).map((c) => c.outlet))]);

const apps = APPS.map((a) => payoutWeeks({ from: w(0), to: w(0), apps: [a] }, now));
ok("the apps one by one add up to all", near(sum(apps.map((r) => r.totals!.paid)), one.totals!.paid) && sum(apps.map((r) => r.orders.length)) === one.orders.length);
const outlets = MONCAFE_OUTLETS.map((o) => payoutWeeks({ from: w(0), to: w(0), outlets: [o] }, now));
ok("the outlets one by one add up to all", near(sum(outlets.map((r) => r.totals!.paid)), one.totals!.paid, 0.3) && sum(outlets.flatMap((r) => r.byApp.map((a) => a.checked))) === run.orders.checked, [sum(outlets.map((r) => r.totals!.paid)), one.totals!.paid]);
ok("an outlet shows only its own orders", outlets.every((r, i) => r.orders.every((o) => o.outlet === MONCAFE_OUTLETS[i])));

const four = payoutWeeks({ from: w(3), to: w(0) }, now);
const singles = [0, 1, 2, 3].map((b) => payoutWeeks({ from: w(b), to: w(b) }, now));
ok("four weeks add up to each of them", near(four.totals!.paid, sum(singles.map((r) => r.totals!.paid)), 0.05) && four.orders.length === sum(singles.map((r) => r.orders.length)));
ok("the change is against the week before", near(one.change!.amount, one.totals!.paid - singles[1].totals!.paid, 0.05), [one.change, singles[1].totals]);
ok("the line ends on the week shown", one.trend.length === 12 && near(one.trend[11].paid, one.totals!.paid));
ok("order keys are unique over 12 weeks", (() => { const o = payoutWeeks({ from: w(11), to: w(0) }, now).orders; return new Set(o.map((x) => `${x.app}|${x.id}|${x.date}`)).size === o.length; })());

const going = payoutWeeks({ from: w(-1), to: w(-1) }, now);
const of = (r: typeof one, a: string) => r.byApp.find((x) => x.app === a)!;
ok("this week: only Grubhub so far, Monday to Wednesday", going.going && !of(going, "DoorDash").money && !of(going, "Uber Eats").money && !!of(going, "Grubhub").money && going.uploads.find((u) => u.source === "Grubhub")!.days.length === 3, going.uploads);
ok("this week isn't compared, and nothing waiting is called a problem", going.change === null && of(going, "DoorDash").toCheck === 0 && of(going, "DoorDash").waiting > 0);
const wed = uploadsOf(last, new Date("2026-12-30T16:00:00Z"));
ok("Wednesday: DoorDash is in, Uber Eats isn't", wed[0].days.length === 7 && wed[1].days.length === 0);

const dd = payoutWeeks({ from: w(0), to: w(0), gap: "doordash" }, now);
ok("DoorDash missing: no figure, no false problems, two apps compared", !of(dd, "DoorDash").money && dd.orders.every((o) => o.app !== "DoorDash") && dd.change!.apps === 2 && near(dd.totals!.paid, sum(["Uber Eats", "Grubhub"].map((a) => of(one, a).money!.paid))));
const gh = payoutWeeks({ from: w(0), to: w(0), gap: "grubhub-days" }, now);
ok("Grubhub missing two days: 5 days counted, the rest wait", of(gh, "Grubhub").money!.orders < of(one, "Grubhub").money!.orders && of(gh, "Grubhub").waiting > 0);
const none = payoutWeeks({ from: w(0), to: w(0), gap: "apps" }, now);
ok("no app reports: no totals, nothing raised", none.totals === null && none.orders.length === 0 && none.change === null);
const pos = payoutWeeks({ from: w(0), to: w(0), gap: "pos" }, now);
ok("no POS: money shows, nothing checked", near(pos.totals!.paid, one.totals!.paid) && pos.byApp.every((a) => a.checked === 0 && a.waiting > 0) && pos.orders.length === 0);

console.log(`\nLast week: paid $${Math.round(one.totals!.paid)} of $${Math.round(one.totals!.sales)}, apps kept ${one.totals!.keptPct.toFixed(1)}%, ${one.orders.length} to check`);

// Kori says what the page says, with and without the Uber Eats report (it comes on Thursday).
async function kori() {
  for (const at of [new Date("2026-12-30T16:00:00Z"), now]) {
    const day = isoDay(lastWeekMonday(at));
    const page = payoutWeeks({ from: day, to: day }, at);
    const said = payoutAnswer(at);
    ok(`Kori: ${page.orders.length} orders to check, as on the page`, said.orders.toCheck === page.orders.length && sum(said.problems.map((p) => p.orders)) === page.orders.length, said.orders);
    ok("Kori: the same money as the page", near(said.totals!.paid, page.totals!.paid), said.totals);
  }
  const early = payoutAnswer(new Date("2026-12-30T16:00:00Z"));
  ok("Kori: nothing about Uber Eats before its report", "notUploadedYet" in early && !!early.notUploadedYet?.includes("Uber Eats") && !early.problems.some((p) => "app" in p && p.app === "Uber Eats"), early.problems);
  let spec: BoardSpec = fromTemplate("payout-check");
  const name = spec.title;
  await changeTool(spec, "Only show DoorDash", (s) => (spec = s)).run({ apps: ["DoorDash"], title: "DoorDash Payout Check" });
  ok("Kori: a filter keeps the name", spec.title === name && spec.apps.join() === "DoorDash", spec);
  await changeTool(spec, "Rename this to DoorDash payouts", (s) => (spec = s)).run({ title: "DoorDash payouts" });
  ok("Kori: renames when asked", spec.title === "DoorDash payouts", spec);
}

kori().then(() => {
  console.log(failed ? `${failed} failed` : "All passed");
  process.exit(failed ? 1 : 0);
});

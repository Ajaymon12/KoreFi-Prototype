// Store payouts: payout %, and DoorDash's marketing report read into offers. Made-up figures, no network.
//   npx tsx scripts/moncafe-store-payouts-test.ts
import { readOfferFiles } from "../src/lib/moncafe/server/storePayoutFiles";
import { payoutsSaid } from "../src/lib/moncafe/server/agent";
import { addOffers, noSums, payoutShare, underLimit, type PayoutApp } from "../src/lib/moncafe/storePayouts";
import { weeklyErrors, weeklyPayouts } from "../src/lib/moncafe/storeReports";
import { CUSTOMER_AGENTS, piecesFor } from "../src/lib/moncafe/customer";
import { sendingSteps } from "../src/lib/moncafe/access";
import { fromSteps } from "../src/lib/moncafe/pieces";

let failed = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? "✓" : "✗"} ${name}${pass ? "" : `  got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};
const throws = (fn: () => unknown) => {
  try {
    fn();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};

const s = (sales: number, paid: number) => ({ ...noSums(), sales, paid });
ok("payout % is paid over sales", payoutShare(s(20000, 13000)) === 0.65);
ok("no sales, no payout %", payoutShare(s(0, -500)) === null && !underLimit(null));
ok("59.9% is under the limit; 60% and 59.96% (shown as 60.0%) aren't", underLimit(0.599) && !underLimit(0.6) && !underLimit(0.5996));

const PROMO = "Date,Campaign name,Type of promotion,Store name,Orders,Sales,Customer discounts from marketing | (Funded by you),Customer discounts from marketing | (Funded by DoorDash),Marketing fees | (including any applicable taxes),New customers acquired,Existing customers acquired,Total customers acquired";
const ADS = "Date,Campaign name,Store name,Impressions,Clicks,Orders,Sales,Marketing fees | (including any applicable taxes),Average CPA,New customers acquired,Existing customers acquired,Total customers acquired";
const file = (name: string, ...rows: string[]) => ({ name, text: rows.join("\n") });
const nameOf = (x: string) => x.replace("Shop ", "");
const spend = '2026-11-01,"Spend $35 get $5 off",Order discount,Shop A,2,80.00,10.00,4.00,1.98,0,2,2';
const promo = file("promo.csv", PROMO, spend, "2026-11-01,Second,Order discount,Shop A,1,40.00,5.00,0,0.99,1,0,1", "2026-11-02,Loyalty Promo - A,NULL,Shop B,3,60.00,9.00,0,0,0,2,3", "2026-11-02,B1G1,\"Buy N, get one\",Shop B,1,20.00,8.00,8.00,0.50,1,0,1");
const ads = file("ads.csv", ADS, "2026-11-02,Advertise,Shop B,900,50,4,100.00,12.00,3.0,1,3,4");
const lines = readOfferFiles([promo, ads], nameOf);
const of = (kind: string) => addOffers(lines.filter((l) => l.kind === kind));

ok("one line per day, store and kind", lines.length === 4, lines);
ok("cost is the store's discounts plus fees, not DoorDash's share", of("spend").cost === 1797 && of("bogo").cost === 850, [of("spend"), of("bogo")]);
ok("campaigns of a kind add up", of("spend").orders === 3 && of("spend").sales === 12000 && of("spend").newCustomers === 1, of("spend"));
ok("the loyalty program is known by its name, and a customer with no label isn't counted", of("loyalty").orders === 3 && of("loyalty").customers === 2, of("loyalty"));
ok("sponsored listings are kept apart as ads", of("ads").cost === 1200 && of("ads").sales === 10000, of("ads"));
ok("stores get KoreFi's names", lines.every((l) => ["A", "B"].includes(l.store)));
ok("a row in two overlapping files counts once", addOffers(readOfferFiles([promo, file("again.csv", PROMO, spend)], nameOf)).orders === addOffers(readOfferFiles([promo], nameOf)).orders);
ok("a new kind of offer stops the import", /doesn't know yet/.test(throws(() => readOfferFiles([file("p.csv", PROMO, "2026-11-01,X,Mystery,Shop A,1,1,1,0,0,0,0,1")], nameOf))));
ok("another report is refused", /isn't a DoorDash marketing report/.test(throws(() => readOfferFiles([file("x.csv", "a,b", "1,2")], nameOf))));

// What Kori says: dollars, not cents, and the lowest payout first.
const line = (store: string, sales: number, paid: number) => ({ ...s(sales, paid), date: "2026-11-02", store, app: "DoorDash" as const });
const said = payoutsSaid({ lines: [line("A", 200000, 140000), line("B", 100000, 50000)], stores: [], offers: [], from: "2026-11-01", to: "2026-11-30" }, "all");
ok("Kori is given dollars", said.total.sales === "$3,000" && said.total.paid === "$1,900" && said.total.payout === "63.3%", said.total);
ok("lowest store first, and how many are under 60%", said.byStore[0].store === "B" && said.storesUnder60 === 1, said.byStore);

// The Payout and Chargeback agents' week: Mon Dec 14 to Sun Dec 20, against the week before. Dec 21 starts a part week, left out.
const day = (date: string, store: string, app: PayoutApp, sales: number, paid: number, refunds = 0) => ({ date, store, app, ...noSums(), orders: 1, sales, paid, refunds });
const reports = { lines: [day("2026-12-07", "A", "DoorDash", 10000, 7000, -100), day("2026-12-13", "B", "Uber Eats", 10000, 6000), day("2026-12-14", "A", "DoorDash", 10000, 6500, -200), day("2026-12-20", "B", "Uber Eats", 10000, 5000, -300), day("2026-12-21", "A", "DoorDash", 99900, 100, -9900)], stores: [], offers: [], from: "2026-12-07", to: "2026-12-21" };
const pay = weeklyPayouts(reports);
ok("the week, its payout %, the low store and the biggest drop", pay.summary === "Dec 14–20: your stores were paid 57.5% of delivery sales ($115 of $200), down 7.5 points from the week before. 1 of 2 stores was under 60%: B (50.0%). Biggest drop: B, down 10.0 points to 50.0%.", pay.summary);
const err = weeklyErrors(reports);
ok("error charges, the change, the stores and the app", err.summary === "Dec 14–20: error charges and refunds cost you $5 ($2.50 of every $100 in sales), $4 more than the week before. Highest: B ($3), A ($2). Most came from Uber Eats ($3).", err.summary);
const back = weeklyErrors({ ...reports, lines: [day("2026-12-14", "A", "DoorDash", 10000, 6500, 700)] });
ok("a week where more came back than was charged", back.summary === "Dec 14–20: the apps gave back $7 more than they charged for errors.", back.summary);
ok("no full week yet", /full week/.test(throws(() => weeklyPayouts({ ...reports, from: "2026-12-15", to: "2026-12-20" }))));
for (const t of CUSTOMER_AGENTS) ok(`${t.name}: every step works for a customer, and nothing is sent`, t.steps.every((x, i) => piecesFor(true).some((p) => p.name === x.piece && (i ? p.actions : p.triggers).some((o) => o.name === x.op))) && !sendingSteps(fromSteps(t.steps)).length);
ok("the demo isn't offered a customer's steps", !piecesFor(false).some((p) => p.actions.some((o) => o.name === "get_store_payouts")));

console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);

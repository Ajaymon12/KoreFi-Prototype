// Store payouts: payout %, and DoorDash's marketing report read into offers. Made-up figures, no network.
//   npx tsx scripts/moncafe-store-payouts-test.ts
import { byDay, readExtras, readOfferFiles, readPayoutFiles, readPos } from "../src/lib/moncafe/server/storePayoutFiles";
import { posAgainstApps } from "../src/lib/moncafe/storePos";
import { payoutsSaid, posSaid, withSampleNote } from "../src/lib/moncafe/server/agent";
import { addOffers, addUp, noSums, payoutShare, plusDays, underLimit, type Extras, type PayoutApp } from "../src/lib/moncafe/storePayouts";
import { alertsBetween, dailyAlerts, weeklyErrors, weeklyPayouts, weeklyPromos } from "../src/lib/moncafe/storeReports";
import { costsMost, offerRows, paidBack, againstUsual, aroundOffer, findings, smallChecks } from "../src/lib/moncafe/storeFindings";
import { OWN_DASHES, ownDashes } from "../src/lib/mvp3/accounts";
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
ok("the fee alone is known too", of("spend").fees === 297, of("spend"));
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

// The payout files: a corrected DoorDash order counts once, what's unpaid, Uber Eats offers and rates.
const DD = "Timestamp local date,Store name,Transaction type,Subtotal,Commission,Marketing fees | (including any applicable taxes),Customer discounts from marketing | (funded by you),Error charges,Adjustments,Net total,Payout date";
const dd = file("dd.csv", DD, "2026-12-01,Shop A,Order,20.00,-3.00,0,0,0,0,17.00,2026-12-03", "2026-12-01,Shop A,Order,-20.00,3.00,0,0,0,0,-17.00,2026-12-03", "2026-12-01,Shop A,Order,22.00,-3.00,0,0,0,0,19.00,2026-12-03", "2026-12-02,Shop A,Order,10.00,-1.50,0,0,0,0,8.50,NULL");
const UE = "Shop name,Dining mode,Customer Uber Membership Status,Order date,Sales (excl. tax),Marketing adjustment,Offers on items (incl. tax),Tax on offers on items,Marketplace Fee,Marketplace fee %,Total payout";
const ue = file("ue.csv", UE, "Shop A,Delivery – partner using Uber app,Non-member,01/12/2026,100.00,5.00,-25.00,0,-21.00,21,59.00", "Shop A,Pickup,Non-member,01/12/2026,10.00,0,0,0,-0.70,7,9.30");
const read = byDay(readPayoutFiles([dd, ue]), nameOf);
const extras = readExtras([dd, ue], nameOf, "2026-12-01", "2026-12-31");
ok("an order DoorDash took back and listed again counts once", addUp(read.filter((l) => l.app === "DoorDash")).orders === 2 && addUp(read.filter((l) => l.app === "DoorDash")).sales === 3200, read);
ok("only what has no payout date is unpaid", JSON.stringify(extras.unpaid) === '[{"store":"A","date":"2026-12-02","amount":850}]', extras.unpaid);
ok("Uber Eats orders with an offer and without", extras.uberOffers.length === 2 && extras.uberOffers.find((x) => x.offer)?.paid === 5900, extras.uberOffers);
ok("delivery and pick-up commission are kept apart", JSON.stringify(extras.uberRates) === '[{"store":"A","pickup":false,"member":false,"rate":21,"base":10000},{"store":"A","pickup":true,"member":false,"rate":7,"base":1000}]', extras.uberRates);
ok("days outside the reports' range are left out", !readExtras([dd, ue], nameOf, "2026-12-03", "2026-12-31").uberOffers.length);

// What the Payout agent adds: money owed, late or not, and a cheaper Uber Eats rate.
const rates = (low: number): Extras["uberRates"] => ["A", "B", "C"].flatMap((store) => [false, true].map((member) => ({ store, pickup: false, member, rate: (store === "A" ? low : 21) + (member ? 3 : 0), base: 100000 })));
const more = (unpaid: Extras["unpaid"], low = 18) => weeklyPayouts({ ...reports, extras: { unpaid, uberOffers: [], uberRates: rates(low), mix: [], oddFees: [] } }).summary;
ok("money owed for the newest days is said to be on its way", /still owed you \$85 for Dec 20 when.*likely in the next payout/.test(more([{ store: "A", date: "2026-12-20", amount: 8500 }])));
ok("money owed for over two weeks looks late", /\$85 of it is more than two weeks old/.test(more([{ store: "A", date: "2026-12-07", amount: 8500 }])));
ok("a store on a lower rate, and what the others paid over it", /A pays 18% commission on delivery orders \(21% for Uber One members\)\. Most other stores pay 21% and 24%\. That difference cost them about \$120/.test(more([])), more([]));
ok("rates within 2 points aren't worth a mention", !/Worth asking/.test(more([], 20)));

// The Promo agent.
const o = (kind: "item" | "smart", sales: number, cost: number, newCustomers: number) => ({ date: "2026-12-15", store: "A", kind, orders: 25, sales, cost, newCustomers, customers: 20, fees: 0 });
const promoData = { ...reports, lines: reports.lines.map((l) => ({ ...l, promos: -1000, ads: -500 })), offers: [o("item", 10000, 900, 2), o("smart", 10000, 2500, 9)], extras: { unpaid: [], uberRates: [], mix: [], oddFees: [], uberOffers: [{ date: "2026-12-15", store: "A", offer: true, orders: 20, sales: 80000, paid: 44000, cost: 20000, funded: 0, fee: 0 }, { date: "2026-12-15", store: "A", offer: false, orders: 20, sales: 50000, paid: 40000, cost: 0, funded: 0, fee: 0 }] } };
const promos = weeklyPromos(promoData).summary;
ok("what offers and ads cost", promos.startsWith("Dec 14–20: offers and ads cost you $30 ($15.00 of every $100 in sales), the same as the week before. Offers were $20 and ads $10."), promos);
ok("the cheapest and dearest DoorDash offers", /Free or discounted item cost the least \(\$9\.00 per \$100 of sales\) and Smart campaign the most \(\$25\.00\)\. Most new customers: Smart campaign \(9\)/.test(promos), promos);
ok("Uber Eats with an offer and without", /with a buy one, get one free item paid you \$22\.00 on \$40\.00 of food, and one without paid \$20\.00 on \$25\.00/.test(promos), promos);

// The Alerts agent: a steady store, then one odd day of each kind.
const steady = (change: Record<string, Partial<ReturnType<typeof day>>>, from = "2026-09-01", n = 42) => ({ lines: Array.from({ length: n }, (_, i) => { const d = plusDays(from, i); return { ...day(d, "A", "DoorDash", 60000, 39000), ads: -2000, ...change[d] }; }), stores: [], offers: [], from, to: plusDays(from, n - 1) });
const kindsOf = (d: ReturnType<typeof steady>) => alertsBetween(d, d.from, d.to).map((a) => `${a.date} ${a.kind}`).join();
ok("a steady store has no alerts", kindsOf(steady({})) === "" && /^Nothing unusual for Oct 6–12/.test(dailyAlerts(steady({})).summary), dailyAlerts(steady({})).summary);
ok("low sales, high ads and a low payout", kindsOf(steady({ "2026-10-08": { sales: 20000, paid: 13000 }, "2026-10-09": { ads: -7000 }, "2026-10-10": { paid: 28000 } })) === "2026-10-10 Low payout,2026-10-09 High ad spend,2026-10-08 Low sales");
ok("days without four weeks behind them aren't judged", kindsOf(steady({ "2026-09-10": { sales: 0, paid: 0 } })) === "");
ok("Thanksgiving week and Christmas aren't judged; the Monday after is", kindsOf(steady({ "2026-11-23": { sales: 0 }, "2026-11-26": { sales: 0 }, "2026-11-29": { sales: 0 }, "2026-11-30": { sales: 0, paid: 0 } }, "2026-10-20")) === "2026-11-30 Low sales");
ok("too little history says so", /five weeks/.test(throws(() => dailyAlerts(steady({}, "2026-09-01", 20)))));
// The dashboard's other tabs.
const flat = steady({});
ok("sales against the same weekdays before", Math.round((againstUsual(steady({ "2026-10-12": { sales: 30000 } }).lines, "2026-10-12", "2026-10-12", "2026-09-01") ?? 9) * 100) === -50 && againstUsual(flat.lines, "2026-10-12", "2026-10-12", "2026-09-01") === 0);
ok("too few weeks to compare gives nothing", againstUsual(flat.lines, "2026-09-08", "2026-09-08", "2026-09-01") === null);
const odd = { ...flat, extras: { unpaid: [], uberOffers: [], uberRates: rates(18), mix: [], oddFees: [{ app: "DoorDash" as const, store: "A", date: "2026-10-09", name: "Extra fee", amount: 6000 }] }, checks: { payouts: { from: "2026-09-01", to: "2026-09-08", count: 2, matched: 1, paid: 5000 }, inPos: { store: "A", orders: 100, found: 90 } } };
ok("a separate fee is one alert and one question", alertsBetween(odd, odd.from, odd.to).map((a) => a.text).join() === "DoorDash charged a separate “Extra fee” of $60" && /Oct 9 at A/.test(smallChecks(odd)[0].text), alertsBetween(odd, odd.from, odd.to));
ok("payouts and orders that don't all match are to ask, not matched", smallChecks(odd).slice(-2).every((c) => !c.ok) && /90 of 100 orders were found, 10 were not/.test(smallChecks(odd).at(-1)!.text), smallChecks(odd));
ok("the cheaper rate is something to ask about", findings(odd)[0]?.title === "A pays a lower commission than your other stores", findings(odd));
const ranOffer = { ...flat, stores: [{ name: "A", franchise: false }], offers: Array.from({ length: 7 }, (_, i) => ({ ...o("item", 10000, 900, 2), kind: "bogo" as const, date: plusDays("2026-09-20", i) })) };
ok("an offer's week against the ones around it", aroundOffer(ranOffer)?.stores[0].before.sales === 420000 && aroundOffer(ranOffer)?.rest === null && aroundOffer(flat) === null, aroundOffer(ranOffer));

// What an offer brought back for each $1, after food.
const nc = { ...flat, lines: [day("2026-10-01", "A", "DoorDash", 100000, 80000)].map((l) => ({ ...l, commission: -20000, paid: 80000 })), offers: [{ date: "2026-10-01", store: "A", kind: "newCustomer" as const, orders: 100, sales: 50000, cost: 10000, fees: 0, newCustomers: 80, customers: 100 }] };
const ncBack = paidBack(nc);
ok("new customers only, less commission and food", ncBack.length === 1 && Math.round(ncBack[0].back) === 50000 - 10000 - 8000 - 12000 && Math.round(ncBack[0].steps.reduce((n, s) => n + s.amount, 0)) === Math.round(ncBack[0].back), ncBack);
ok("a higher food cost brings back less", Math.round(paidBack(nc, 50)[0].back) === 12000 && Math.round(paidBack({ ...nc, foodPct: 50 })[0].back) === 12000);
ok("no other stores to compare with: buy one, get one isn't rated", paidBack(ranOffer).length === 0);
const ncRows = offerRows({ ...nc, lines: nc.lines.map((l) => ({ ...l, promos: -15000 })) }, () => true);
ok("every offer, and the part no report explains, add up to the app's cost", ncRows.map((r) => `${r.name} ${r.cost}`).join() === "New customer discount 10000,Other offers 5000", ncRows);
const lost = { ...flat, checks: { inPos: { store: "A", orders: 9, found: 9, missing: [{ date: "2026-10-09", app: "Grubhub" as const, amount: 4000 }, { date: "2026-10-10", app: "Grubhub" as const, amount: 6000 }] } } };
ok("orders in the POS but not the payouts are first to ask about", findings(lost)[0]?.short.title === "Ask Grubhub about 2 orders" && findings(lost)[0].amount === "$100" && /cancelled/.test(findings(lost)[0].why), findings(lost));
const dear = [day("2026-10-01", "A", "DoorDash", 10000, 5000), day("2026-10-01", "B", "DoorDash", 10000, 9000)].map((l, i) => ({ ...l, commission: 0, promos: 0, ads: i ? -1000 : -5000, refunds: 0, other: 0 }));
ok("where a store gives up the most", costsMost(dear.slice(0, 1), dear)?.label === "ads" && costsMost(dear.slice(1), dear) === null);

// One agent, one dashboard: it appears once that agent has run, and another agent can't fill it.
const ran = (skillId: string, id?: string) => ({ state: { skillId, ...(id && { dashboard: { id } }) } });
ok("every agent has its own dashboard, and every dashboard an agent", CUSTOMER_AGENTS.length === OWN_DASHES.length && new Set(OWN_DASHES.map((d) => d.id)).size === OWN_DASHES.length && CUSTOMER_AGENTS.every((t) => OWN_DASHES.some((d) => d.workflow === t.skillId && d.id === `dash-${t.steps.find((x) => x.op === "update_dashboard")?.input.dashboard}`)));
ok("no dashboard before a run", ownDashes([ran("payouts"), ran("promo")], true).length === 0);
ok("a run brings its own dashboard only", ownDashes([ran("payouts", "dash-stores"), ran("promo"), ran("alerts")], true).map((d) => d.id).join() === "dash-stores");
ok("another agent can't fill it", ownDashes([ran("chargebacks", "dash-stores")], true).length === 0);
ok("without payout reports, the uploaded sales", ownDashes([], false).map((d) => d.title).join() === "Sales");
// The POS (Toast) beside the apps: both before discounts, no voided orders, no names, and samples always said to be samples.
const TOAST = "Order Id,Opened,Tab Names,Dining Options,Discount Amount,Amount,Voided";
const toast = { name: "OrderDetails.csv", text: [TOAST, "1,12/14/26 1:00 PM,Jane Roe,DoorDash - Delivery,20.00,80.00,false", "1,12/14/26 1:00 PM,Jane Roe,DoorDash - Delivery,20.00,80.00,false", "2,12/15/26 1:00 AM,Sam Poe,Dine In,1.00,30.00,false", "3,12/14/26 2:00 PM,Al Doe,Dine In,0,99.00,true"].join("\n") };
const posDays = readPos([toast], "2026-12-01", "2026-12-31");
ok("Toast: once per order, no voided ones, after midnight is the day before", JSON.stringify(posDays) === '[{"date":"2026-12-14","channel":"DoorDash","orders":1,"sales":8000,"discounts":2000},{"date":"2026-12-14","channel":"In store, dine in","orders":1,"sales":3000,"discounts":100}]', posDays);
const posReports = { lines: [day("2026-12-14", "A", "DoorDash", 10000, 7000), day("2026-12-14", "B", "DoorDash", 10000, 6000)], stores: ["A", "B", "C"].map((name) => ({ name, franchise: false })), offers: [], from: "2026-12-14", to: "2026-12-14" };
const posA = { store: "A", sample: false, days: posDays };
const posB = { store: "B", sample: true, days: [{ date: "2026-12-14", channel: "DoorDash", orders: 1, sales: 9000, discounts: 0 }] };
ok("POS discounts are added back before comparing", posAgainstApps(posA, posReports.lines, "2026-12-14", "2026-12-14")?.apps[0].difference === 0);
const posKori = posSaid(posReports, [posA, posB], "all");
ok("every store, furthest below the app first, and which are samples", posKori?.byStore.map((x) => `${x.store} ${x.posData} ${x.difference}`).join() === "B sample −$10,A real $0" && posKori.allStores.difference === "−$10" && posKori.covers.storesWithoutPos.join() === "C", posKori);
ok("an answer from samples says so, once", /sample data for every store except A/.test(withSampleNote("B is $10 short.", [posKori])) && withSampleNote("Sample figures: $10.", [posKori]) === "Sample figures: $10.");
ok("a real store alone needs no note", withSampleNote("A matches.", [posSaid(posReports, [posA, posB], "all", "a")]) === "A matches.");
ok("a store by its My restaurant name, or told it isn't there", posSaid(posReports, [posA, posB], "all", "A & Main")?.byStore.length === 1 && /“Zed”/.test(posSaid(posReports, [posA, posB], "all", "Zed")?.storeNotFound ?? ""));
ok("no POS orders, no answer", posSaid(posReports, [], "all") === null);

for (const t of CUSTOMER_AGENTS) ok(`${t.name}: every step works for a customer, and nothing is sent`, t.steps.every((x, i) => piecesFor(true).some((p) => p.name === x.piece && (i ? p.actions : p.triggers).some((o) => o.name === x.op))) && !sendingSteps(fromSteps(t.steps)).length);
ok("the demo isn't offered a customer's steps", !piecesFor(false).some((p) => p.actions.some((o) => o.name === "get_store_payouts")));

console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);

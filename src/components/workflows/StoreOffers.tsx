"use client";
// The Promo agent's dashboard: what offers and ads cost in each app, how DoorDash's orders split, DoorDash's offers (DoorDashOffers), Uber Eats'
// buy one, get one store by store, and DoorDash's against the weeks around it.
import { Section } from "@/components/moncafe/board/blocks";
import { CardTray, reportCard } from "@/components/finance/reportParts";
import { aroundOffer, freeItem, menuValue, type Around } from "@/lib/moncafe/storeFindings";
import { addUp, dayRange, PAYOUT_APPS, share, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { ToAsk } from "./StoreChecks";
import { StorePage, useStoreFilters } from "./StorePage";
import { DoorDashOffers } from "./DoorDashOffers";
import { count, pct, PlainTable, quiet, upDown, usd, usd2 } from "./storePayoutParts";

const card = cn(reportCard.card, "gap-1 @xl/cards:flex-1 @xl/cards:basis-0 @max-4xl/cards:p-4");

export function OffersDashboard({ data }: { data: StorePayouts }) {
  const { period, stores, filters } = useStoreFilters(data);
  const here = (x: { date: string; store: string }) => stores.has(x.store) && x.date >= period.from && x.date <= period.to;
  const lines = data.lines.filter(here);
  const all = addUp(lines);
  const apps = PAYOUT_APPS.map((app) => ({ app, s: addUp(lines.filter((l) => l.app === app)) }));
  const uber = apps.find((a) => a.app === "Uber Eats")!.s;
  const split = (k: "promos" | "ads") => apps.filter((a) => a.s[k] < 0).map((a) => `${a.app} ${usd(-a.s[k])}`).join(" · ") || "None in this period";
  const [w, wo] = [true, false].map((o) => freeItem(data, o, here));
  const enough = w.orders >= 5 && wo.orders >= 5;
  const more = enough ? w.paid / w.orders - wo.paid / wo.orders : 0;
  const mix = (data.extras?.mix ?? []).filter(here).reduce((t, x) => ({ ad: t.ad + x.ad, offer: t.offer + x.offer, both: t.both + x.both, none: t.none + x.none }), { ad: 0, offer: 0, both: 0, none: 0 });
  const orders = mix.ad + mix.offer + mix.both + mix.none;
  const byStore = [...stores]
    .map((store) => ({ store, w: freeItem(data, true, (x) => here(x) && x.store === store), wo: freeItem(data, false, (x) => here(x) && x.store === store), sales: addUp(lines.filter((l) => l.store === store && l.app === "Uber Eats")).sales }))
    .filter((x) => x.sales > 0)
    .sort((a, b) => b.w.cost / b.sales - a.w.cost / a.sales);
  const uberRow = (a: typeof w, b: typeof w, sales: number) =>
    a.orders
      ? [{ v: count(a.orders), sub: `${Math.round((100 * a.orders) / (a.orders + b.orders))} of every 100` }, { v: usd(a.cost), sub: pct(sales > 0 ? a.cost / sales : null) }, a.orders >= 5 ? usd2(a.paid / a.orders) : "–", b.orders >= 5 ? usd2(b.paid / b.orders) : "–"]
      : ["None", "–", "–", b.orders >= 5 ? usd2(b.paid / b.orders) : "–"];
  const around = aroundOffer(data);

  return (
    <StorePage title="Offers and ads" filters={filters} from={`From the DoorDash, Uber Eats and Grubhub payout reports and DoorDash's marketing report, ${dayRange(data.from, data.to)}.`}>
      <div className="flex flex-col gap-6">
      <CardTray label="Offers and ads" className="@xl/cards:flex-row">
        <div className={card}>
          <p className={reportCard.title}>Offers cost you</p>
          <p className={reportCard.big}>{usd(-all.promos)}</p>
          <p className={reportCard.sub}>{pct(share(-all.promos, all))} of sales. {split("promos")}</p>
        </div>
        <div className={card}>
          <p className={reportCard.title}>Ads cost you</p>
          <p className={reportCard.big}>{usd(-all.ads)}</p>
          <p className={reportCard.sub}>{pct(share(-all.ads, all))} of sales. {split("ads")}</p>
        </div>
        {data.extras && (
          <div className={card}>
            <p className={reportCard.title}>Uber Eats buy one, get one</p>
            <p className={reportCard.big}>{enough ? `${more > 0 ? "+" : ""}${usd2(more)}` : "–"}</p>
            <p className={reportCard.sub}>{enough ? `more paid for an order with the free item: ${usd2(w.paid / w.orders)}, against ${usd2(wo.paid / wo.orders)}. The item is worth about ${usd(menuValue(w) / w.orders)} on the menu.` : "Too few orders in this period to compare."}</p>
          </div>
        )}
      </CardTray>

      {orders > 0 && (
        <Section title="Out of every 100 DoorDash orders">
          <CardTray label="Out of every 100 DoorDash orders" className="@xl/cards:flex-row">
            {([["Ad only", mix.ad], ["Offer only", mix.offer], ["Ad and offer", mix.both], ["No ad or offer", mix.none]] as const).map(([label, n]) => (
              <div key={label} className={card}>
                <p className={reportCard.title}>{label}</p>
                <p className={reportCard.big}>{Math.round((100 * n) / orders)}</p>
                <p className={reportCard.sub}>{count(n)} orders</p>
              </div>
            ))}
          </CardTray>
          <p className={quiet}>Worked out from the ad fee and the discount on each order. These are orders, not customers.</p>
        </Section>
      )}

      {data.offers.length > 0 && <DoorDashOffers lines={data.offers.filter(here)} />}

      {uber.sales > 0 && data.extras && (
        <Section title="Uber Eats buy one, get one">
          <PlainTable
            label="Uber Eats buy one, get one"
            first="Store"
            cols={["Orders with the free item", "Cost to you", "Paid per order with it", "Paid per order without it"]}
            rows={[...byStore.map((x) => ({ key: x.store, name: x.store, cells: uberRow(x.w, x.wo, x.sales) })), { key: "all", name: `All ${byStore.length} stores`, strong: true, cells: uberRow(w, wo, uber.sales) }]}
          />
          <p className={quiet}>Highest cost first, as a share of the store&apos;s Uber Eats sales. Cost is your part of the free item plus Uber Eats&apos; fee. The two kinds of order can differ in other ways too, so this isn&apos;t a test. The reports don&apos;t say which customers were new.</p>
        </Section>
      )}

      {around && (
        <Section title="DoorDash buy one, get one, before and after">
          <PlainTable
            label="DoorDash buy one, get one, before and after"
            first="Store"
            cols={["Paid before", "Paid with the offer", "Paid after", "Sales before", "Sales with the offer", "Sales after"]}
            rows={[
              { key: "ran", strong: true, name: around.stores.length === 1 ? around.stores[0].store : `${around.stores.length} stores with the offer`, cells: aroundRow(together(around.stores)) },
              ...(around.stores.length > 1 ? around.stores.map((x) => ({ key: x.store, name: x.store, cells: aroundRow(x) })) : []),
              ...(around.rest ? [{ key: "rest", name: around.rest.store, cells: aroundRow(around.rest) }] : []),
            ]}
          />
          <p className={quiet}>
            All DoorDash orders, before food cost. Before is {around.dates.before}, with the offer {around.dates.during}, and after {around.dates.after}{around.skipped ? ", without the holiday week" : ""}. These dates stay the same whatever period is picked. The stores without the offer show what else was changing.
          </p>
        </Section>
      )}
      <ToAsk data={data} about="offers" />
      </div>
    </StorePage>
  );
}

function together(xs: Around[]): Around {
  const add = (k: "before" | "during" | "after") => ({ sales: xs.reduce((n, x) => n + x[k].sales, 0), paid: xs.reduce((n, x) => n + x[k].paid, 0) });
  return { store: "", before: add("before"), during: add("during"), after: add("after") };
}
const aroundRow = (x: Around) =>
  (["paid", "sales"] as const).flatMap((k) => [usd(x.before[k]), { v: usd(x.during[k]), sub: x.before[k] > 0 ? upDown(x.during[k] / x.before[k] - 1) : undefined }, usd(x.after[k])]);

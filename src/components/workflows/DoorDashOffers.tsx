"use client";
// What each kind of DoorDash offer cost and brought in, cheapest first, then store by store. Sponsored listings go last:
// they're paid placement, and one order can count under both an offer and a listing, so there's no total.
import { Fragment, useState } from "react";
import { Section } from "@/components/moncafe/board/blocks";
import { rowCls } from "@/components/finance/reportParts";
import { Note } from "@/components/mvp3/pageParts";
import { addOffers, OFFER_KINDS, type OfferKind, type OfferLine, type OfferSums } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { FigureTable, num, quiet, StoreToggle, usd } from "./storePayoutParts";

const COLS = ["Cost per $100", "New customers", "Orders", "Sales", "Cost"];
const costShare = (s: OfferSums) => (s.sales > 0 ? s.cost / s.sales : Infinity);
const cheapest = (a: { s: OfferSums }, b: { s: OfferSums }) => costShare(a.s) - costShare(b.s);

export function DoorDashOffers({ lines }: { lines: OfferLine[] }) {
  const [open, setOpen] = useState<OfferKind | null>(null);
  const rows = (Object.keys(OFFER_KINDS) as OfferKind[])
    .map((kind) => {
      const mine = lines.filter((l) => l.kind === kind);
      const stores = [...Map.groupBy(mine, (l) => l.store)].map(([store, ls]) => ({ store, s: addOffers(ls) })).filter((x) => x.s.orders > 0 || x.s.cost > 0);
      return { kind, s: addOffers(mine), stores: stores.sort(cheapest) };
    })
    .filter((r) => r.stores.length > 0)
    .sort((a, b) => Number(a.kind === "ads") - Number(b.kind === "ads") || cheapest(a, b));

  return (
    <Section title="DoorDash offers">
      {rows.length === 0 ? (
        <Note title="No DoorDash offers here" text="None of these stores had an offer or sponsored listing in this period." />
      ) : (
        <FigureTable
          label="DoorDash offers"
          head={(name) => (
            <>
              <th scope="col" className={cn(name, "text-(--color-text-secondary)")}>Offer</th>
              {COLS.map((c) => <th scope="col" key={c} className={cn(num, "font-normal")}>{c}</th>)}
            </>
          )}
        >
          {(name) =>
            rows.map((r) => {
              const on = open === r.kind;
              const at = r.stores.length === 1 ? r.stores[0].store : `${r.stores.length} stores`;
              return (
                <Fragment key={r.kind}>
                  <tr className={rowCls}>
                    <th scope="row" className={cn(name, "p-0")}>
                      <StoreToggle open={on} onToggle={() => setOpen(on ? null : r.kind)} name={OFFER_KINDS[r.kind]} sub={r.kind === "ads" ? `Ads, not an offer · ${at}` : at} />
                    </th>
                    <OfferFigures s={r.s} strong />
                  </tr>
                  {on &&
                    r.stores.map((x) => (
                      <tr key={x.store} className={rowCls}>
                        <th scope="row" className={cn(name, "pl-[34px] text-(--color-text-secondary)")}>{x.store}</th>
                        <OfferFigures s={x.s} />
                      </tr>
                    ))}
                </Fragment>
              );
            })
          }
        </FigureTable>
      )}
      <p className={quiet}>
        Cost is the discounts the store paid for plus DoorDash&apos;s marketing fees, before commission; per $100 means per $100 of sales. New customers are a share of those DoorDash labels new or returning. Offers ran at different stores and on different days, so this isn&apos;t a like-for-like test. An order may count under both an offer and sponsored listings.
      </p>
    </Section>
  );
}

function OfferFigures({ s, strong }: { s: OfferSums; strong?: boolean }) {
  // DoorDash labels too few of them to say: a share of one or two people would mislead.
  const known = s.customers > 0 && s.customers >= s.orders / 2;
  return (
    <>
      <td className={cn(num, strong && "font-medium")}>{s.sales > 0 ? `$${((s.cost / s.sales) * 100).toFixed(2)}` : "–"}</td>
      <td className={num}>
        {known && <span className={quiet}>{s.newCustomers.toLocaleString("en-US")} of {s.customers.toLocaleString("en-US")}</span>} {known ? `${Math.round((s.newCustomers / s.customers) * 100)}%` : <span className={quiet}>Not reported</span>}
      </td>
      <td className={num}>{s.orders.toLocaleString("en-US")}</td>
      <td className={num}>{usd(s.sales)}</td>
      <td className={num}>{usd(s.cost)}</td>
    </>
  );
}

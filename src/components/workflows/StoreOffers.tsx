"use client";
// Promos, the Promo agent's dashboard: what offers and ads cost, what came back for each dollar put into them, and how DoorDash's orders came in. Then four
// tabs: the offers that can be rated, DoorDash's orders, every offer, and every store. An offer opens in the side panel.
import { useState } from "react";
import { Button } from "@/components/shadcn/button";
import { AppLogo } from "@/components/moncafe/board/blocks";
import { grid, rowCls, strongRow } from "@/components/finance/reportParts";
import { CountTabs } from "@/components/ui/CountTabs";
import { offerRows, paidBack, type OfferRow, type PaidBack } from "@/lib/moncafe/storeFindings";
import { addUp, dayRange, PAYOUT_APPS, share, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { OfferPanel } from "./OfferPanel";
import { StorePage, useStoreFilters } from "./StorePage";
import { arrowCell, OpenCell, Two } from "./StorePayoutsDashboard";
import { AppLabel } from "./StorePanel";
import { count, FigureTable, num, pct, perDollar, quiet, red, SortHead, SplitBar, TopCard, TopCards, usd, type Sort } from "./storePayoutParts";

type Tab = "back" | "orders" | "offers" | "stores";
type StoreKey = "store" | "sales" | "promos" | "ads" | "all" | "share";
const SHORT: Record<PaidBack["id"], string> = { newCustomer: "New customers", bogo: "Buy one, get one" };
const rated = (r: OfferRow, back: PaidBack[]) => back.find((b) => `dd-${b.id}` === r.id);

export function OffersDashboard({ data, onChanged }: { data: StorePayouts; /** The food cost was changed. */ onChanged: () => void }) {
  const { period, stores, app, filters, appFilter } = useStoreFilters(data, true);
  const [tab, setTab] = useState<Tab>("back");
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<StoreKey>>({ key: "share", up: false });
  const here = (x: { date: string; store: string }) => stores.has(x.store) && x.date >= period.from && x.date <= period.to;
  const lines = data.lines.filter((l) => here(l) && (app === "all" || l.app === app));
  const all = addUp(lines);
  const spent = -(all.promos + all.ads);
  const ads = PAYOUT_APPS.map((a) => ({ label: `${a} ads`, amount: -addUp(lines.filter((l) => l.app === a)).ads })).filter((a) => Math.round(a.amount / 100) > 0);
  const back = paidBack(data).filter((b) => (app === "all" || app === b.app) && b.stores.some((s) => stores.has(s)));
  const offers = offerRows(data, here).filter((o) => app === "all" || o.app === app);
  // The biggest ones that can't be rated yet are named too, so the card doesn't look like all there is.
  const unrated = offers.filter((o) => !o.id.endsWith("-rest") && !rated(o, back)).sort((a, b) => b.cost - a.cost).slice(0, Math.max(0, 4 - back.length));
  const most = Math.max(2, ...back.map((b) => b.back / b.cost)) * 1.1;
  const mix = (data.extras?.mix ?? []).filter(here).reduce((t, x) => ({ ad: t.ad + x.ad, offer: t.offer + x.offer, both: t.both + x.both, none: t.none + x.none }), { ad: 0, offer: 0, both: 0, none: 0 });
  const orders = app === "all" || app === "DoorDash" ? mix.ad + mix.offer + mix.both + mix.none : 0;
  const of100 = (n: number) => Math.round((100 * n) / orders);
  const byStore = [...Map.groupBy(lines, (l) => l.store)].map(([store, ls]) => ({ store, s: addUp(ls) })).filter((x) => x.s.sales > 0);
  const keyOf = (s: typeof all, k: StoreKey) => (k === "sales" ? s.sales : k === "promos" ? -s.promos : k === "ads" ? -s.ads : k === "all" ? -(s.promos + s.ads) : -(s.promos + s.ads) / s.sales);
  byStore.sort((a, b) => (sort.key === "store" ? a.store.localeCompare(b.store) : keyOf(a.s, sort.key) - keyOf(b.s, sort.key)) * (sort.up ? 1 : -1));
  const head = { sort, onSort: setSort };
  const [row, paid] = [offers.find((o) => o.id === open), back.find((b) => `dd-${b.id}` === open)];
  const toggle = (id: string) => setOpen(open === id ? null : id);
  const total = { cost: back.reduce((n, b) => n + b.cost, 0), back: back.reduce((n, b) => n + b.back, 0) };
  const left = (n: number) => `${n > 0 ? "+" : ""}${usd(n)}`;

  return (
    <StorePage title="Promos" filters={<>{filters}{appFilter}</>}>
      <TopCards className="@2xl/top:grid-cols-[1fr_1.25fr_0.8fr] @4xl/top:grid-cols-[1.2fr_1.45fr_0.8fr]">
        <TopCard title="Spent on offers and ads" big={usd(spent)} sub={`${pct(share(spent, all))} of ${usd(all.sales)} in app sales`}>
          <SplitBar parts={[{ label: "Offers", amount: -all.promos }, ...ads]} />
        </TopCard>
        <TopCard title="You get back, from each $1" aside="To date">
          {back.length + unrated.length === 0 ? (
            <p className="text-body-md text-(--color-text-secondary)">No offers to rate yet</p>
          ) : (
            <ul className="space-y-4">
              {back.map((b) => {
                const r = b.back / b.cost;
                return (
                  <li key={b.id} className={cardRow}>
                    <AppName app={b.app} name={SHORT[b.id]} />
                    <span aria-hidden className="relative h-1.5 flex-1 rounded-circle bg-(--gray-300)">
                      <span className={cn("block h-full rounded-circle", r < 1 ? "bg-(--color-danger-default)" : "bg-(--gray-1100)")} style={{ width: `${Math.max(0, Math.min(1, r / most)) * 100}%` }} />
                      <span className="absolute -inset-y-1 w-0.5 bg-(--color-text-primary)" style={{ left: `${100 / most}%` }} />
                      {b === back[0] && <span className={cn(quiet, "absolute bottom-full mb-1 -translate-x-1/2")} style={{ left: `${100 / most}%` }}>$1</span>}
                    </span>
                    <span className={cn("w-13 text-right text-body-lg tabular-nums", r < 1 && red)}>{perDollar(r)}</span>
                  </li>
                );
              })}
              {unrated.map((o) => <li key={o.id} className={cardRow}><AppName app={o.app} name={o.name} /><span className={cn(quiet, "flex-1 text-right")}>Not rated yet</span></li>)}
            </ul>
          )}
        </TopCard>
        {orders > 0 && (
          <TopCard title="DoorDash orders" big={`${100 - of100(mix.none)} of 100`} sub="came with an ad or offer">
            <Button variant="outline" className="kf-button" onClick={() => setTab("orders")}>See the split</Button>
          </TopCard>
        )}
      </TopCards>

      <CountTabs<Tab> label="Promos" value={tab} onChange={(t) => { setTab(t); setOpen(null); }} tabs={[{ key: "back", label: "Paid back" }, ...(orders > 0 ? [{ key: "orders" as const, label: "Orders" }] : []), { key: "offers", label: "All offers" }, { key: "stores", label: "Stores" }]} />

      {tab === "back" &&
        (back.length === 0 ? (
          <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No offer here can be rated yet. All offers shows what each one cost.</p>
        ) : (
          <FigureTable label="Offers that can be rated" tight={!!open} head={(name) => <><th scope="col" className={name}>Offer</th><Heads of={[...(open ? [] : ["Stores"]), "Ran", "You spent", "Left after food", "Back per $1"]} app /></>}>
            {(name) => (
              <>
                {back.length > 1 && (
                  <tr className={cn(rowCls, strongRow, "font-medium")}>
                    <th scope="row" className={cn(name, "font-medium")}>Rated offers</th>
                    <td className={grid} />{!open && <td className={num} />}<td className={num} />
                    <td className={num}>{usd(total.cost)}</td><td className={num}>{left(total.back - total.cost)}</td><td className={num}>${(total.back / total.cost).toFixed(2)}</td>
                    <td className={cn(arrowCell, "bg-(--gray-200)")} />
                  </tr>
                )}
                {back.map((b) => (
                  <OfferTr key={b.id} name={name} label={b.name} app={b.app} on={open === `dd-${b.id}`} onOpen={() => toggle(`dd-${b.id}`)}>
                    {!open && <td className={num}>{b.stores.length}</td>}<td className={num}>{b.ran}</td><td className={num}>{usd(b.cost)}</td>
                    <td className={cn(num, b.back < b.cost && red)}>{left(b.back - b.cost)}</td>
                    <td className={cn(num, b.back < b.cost && red)}>${(b.back / b.cost).toFixed(2)}</td>
                  </OfferTr>
                ))}
              </>
            )}
          </FigureTable>
        ))}

      {tab === "orders" && orders > 0 && (
        <section aria-labelledby="split-h" className="kf-surface p-5">
          <h2 id="split-h" className="text-body-lg text-(--color-text-primary)">{100 - of100(mix.none)} of every 100 DoorDash orders came with an ad or an offer</h2>
          <div aria-hidden className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-circle">
            {MIX.map((m) => <span key={m.key} className={m.look} style={{ width: `${(100 * mix[m.key]) / orders}%` }} />)}
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-5 @2xl:grid-cols-4 sm:grid-cols-4">
            {MIX.map((m) => (
              <div key={m.key}>
                <dt className={cn(quiet, "flex items-center gap-1.5")}><span aria-hidden className={cn("size-2 rounded-circle", m.look)} />{m.label}</dt>
                <dd className="text-[26px] leading-9 text-(--color-text-primary) tabular-nums">{of100(mix[m.key])}</dd>
                <dd className={quiet}>{count(mix[m.key])} orders</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {tab === "offers" &&
        (offers.length === 0 ? (
          <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No offers ran for these choices.</p>
        ) : (
          <FigureTable label="All offers" tight={!!open} head={(name) => <><th scope="col" className={name}>Offer</th><Heads of={["Stores", "Orders", "Sales", "Cost", "Cost per $100 sold", "Back per $1"]} app /></>}>
            {(name) =>
              offers.map((o) => {
                const b = rated(o, back);
                return (
                  <OfferTr key={o.id} name={name} label={o.name} app={o.app} on={open === o.id} onOpen={() => toggle(o.id)}>
                    <td className={num}>{o.stores.length}</td>
                    <td className={num}>{o.orders === null ? "–" : count(o.orders)}</td>
                    <td className={num}>{o.sales === null ? "–" : usd(o.sales)}</td>
                    <td className={num}>{usd(o.cost)}</td>
                    <td className={num}>{o.sales ? `$${((100 * o.cost) / o.sales).toFixed(2)}` : "–"}</td>
                    <td className={cn(num, b && b.back < b.cost && red)}>{b ? `$${(b.back / b.cost).toFixed(2)}` : <span className={quiet}>Not rated yet</span>}</td>
                  </OfferTr>
                );
              })
            }
          </FigureTable>
        ))}

      {tab === "stores" && (
        <FigureTable
          label="Offers and ads at each store"
          head={(name) => (
            <>
              <SortHead<StoreKey> k="store" label="Store" low className={name} {...head} />
              <SortHead<StoreKey> k="sales" label="App sales" {...head} />
              <SortHead<StoreKey> k="promos" label="Offers" {...head} />
              <SortHead<StoreKey> k="ads" label="Ads" {...head} />
              <SortHead<StoreKey> k="all" label="Offers and ads" {...head} />
              <SortHead<StoreKey> k="share" label="Of app sales" {...head} />
            </>
          )}
        >
          {(name) =>
            [...(byStore.length > 1 ? [{ store: `All ${byStore.length} stores`, s: all }] : []), ...byStore].map((x, i) => {
              const strong = i === 0 && byStore.length > 1;
              return (
                <tr key={x.store} className={cn(rowCls, strong && cn(strongRow, "font-medium"))}>
                  <th scope="row" className={cn(name, strong && "font-medium")}>{x.store}</th>
                  <Two top={usd(x.s.sales)} under={`${count(x.s.orders)} orders`} />
                  <Two top={usd(-x.s.promos)} under={pct(share(-x.s.promos, x.s))} />
                  <Two top={usd(-x.s.ads)} under={pct(share(-x.s.ads, x.s))} />
                  <Two top={usd(-(x.s.promos + x.s.ads))} />
                  <Two top={pct(share(-(x.s.promos + x.s.ads), x.s))} />
                </tr>
              );
            })
          }
        </FigureTable>
      )}

      {(row || paid) && <OfferPanel key={open} data={data} row={row} paid={paid} period={dayRange(period.from, period.to)} here={here} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </StorePage>
  );
}

const cardRow = "flex h-6 items-center gap-3 text-body-md text-(--color-text-primary)";
const MIX = [
  { key: "ad", label: "Ad only", look: "bg-(--color-primary)" },
  { key: "offer", label: "Offer only", look: "bg-(--gray-1100)" },
  { key: "both", label: "Ad and offer", look: "bg-(--gray-1000)" },
  { key: "none", label: "No ad or offer", look: "bg-(--gray-700)" },
] as const;
const AppName = ({ app, name }: { app: string; name: string }) => <span className="flex w-34 shrink-0 @4xl/top:w-40 items-center gap-2"><AppLogo app={app} /><span className="truncate">{name}</span></span>;

function Heads({ of, app }: { of: string[]; app?: boolean }) {
  return (
    <>
      {app && <th scope="col" className={cn(grid, "px-3 text-left font-normal")}>App</th>}
      {of.map((c) => <th scope="col" key={c} className={cn(num, "font-normal")}>{c}</th>)}
      <th scope="col" className={arrowCell}><span className="sr-only">Details</span></th>
    </>
  );
}
function OfferTr({ name, label, app, on, onOpen, children }: { name: string; label: string; app: string; on: boolean; onOpen: () => void; children: React.ReactNode }) {
  return (
    <tr onClick={onOpen} className={cn(rowCls, "cursor-pointer", on && "[&>*]:bg-(--brand-200)")}>
      <th scope="row" className={name}>{label}</th>
      <td className={cn(grid, "px-3 whitespace-nowrap")}><AppLabel app={app} /></td>
      {children}
      <OpenCell label={`${label}, ${app}`} on={on} onOpen={onOpen} />
    </tr>
  );
}

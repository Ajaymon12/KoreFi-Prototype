"use client";
// One offer, in the side panel of Promos: what came back for each dollar and how that's worked out, the period's figures, its stores, and the food cost it uses.
import { useState } from "react";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { mc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { aroundOffer, FOOD_PCT, freeItem, type OfferRow, type PaidBack } from "@/lib/moncafe/storeFindings";
import type { StorePayouts } from "@/lib/moncafe/storePayouts";
import { count, PanelGroup, PanelRow, PanelTop, pct, perDollar, quiet, red, Small, usd, usd2 } from "./storePayoutParts";

export function OfferPanel({ data, row, paid, period, here, onClose, onChanged }: { data: StorePayouts; /** In the picked period, if it ran then. */ row?: OfferRow; /** Over all the reports, if it can be rated. */ paid?: PaidBack; period: string; here: (x: { date: string; store: string }) => boolean; onClose: () => void; onChanged: () => void }) {
  const [w, wo] = row?.id === "ue-item" ? [true, false].map((o) => freeItem(data, o, here)) : [];
  const around = paid?.id === "bogo" ? aroundOffer(data) : null;
  return (
    <DetailDrawer open simple onClose={onClose} title={(paid ?? row)!.name} meta={`${(paid ?? row)!.app}${paid ? ` · ${paid.ran}` : ""}`}>
      {paid ? (
        <PanelTop label="You get back, from each $1" big={perDollar(paid.back / paid.cost)} bad={paid.back < paid.cost} sub={`${paid.back < paid.cost ? "You lost" : "You made"} ${usd(Math.abs(paid.back - paid.cost))} on ${usd(paid.cost)} spent`} />
      ) : (
        <PanelTop label="Cost to you" big={usd(row!.cost)} sub={period} finding="Not rated yet" />
      )}
      {!paid && <p className={`${quiet} mt-1`}>The reports don’t show which of these orders you’d have had anyway.</p>}
      {paid && (
        <PanelGroup title="How it’s worked out">
          <PanelRow label="Came back to you" value={usd(paid.back)}><Small rows={paid.steps.map((s) => ({ label: s.label, value: usd(s.amount) }))} /></PanelRow>
          <PanelRow label="You spent" value={usd(paid.cost)} />
          <p className={`${quiet} py-3`}>{paid.note} Staff and rent aren’t counted.</p>
        </PanelGroup>
      )}
      {row && (
        <PanelGroup title={period}>
          {row.orders !== null && <PanelRow label="Orders" value={count(row.orders)} />}
          {row.sales !== null && <PanelRow label="Sales" value={usd(row.sales)} />}
          {paid && <PanelRow label="Cost" value={usd(row.cost)} />}
          {!!row.sales && <PanelRow label="Cost per $100 sold" value={usd2((10000 * row.cost) / row.sales)} />}
          {row.fresh && <PanelRow label="From new customers" value={pct(row.fresh.n / row.fresh.of)} />}
          {w && wo && w.orders >= 5 && wo.orders >= 5 && (
            <PanelRow label="Paid per order" value={usd2(w.paid / w.orders)}><Small rows={[{ label: "With the free item", value: usd2(w.paid / w.orders) }, { label: "Without it", value: usd2(wo.paid / wo.orders) }]} /></PanelRow>
          )}
          <PanelRow label={row.stores.length === 1 ? row.stores[0].store : `${row.stores.length} stores`} value={usd(row.cost)}>
            <Small rows={row.stores.map((s) => ({ label: s.store, sub: s.orders === null ? undefined : `${count(s.orders)} orders`, value: usd(s.cost) }))} />
          </PanelRow>
        </PanelGroup>
      )}
      {around && (
        <PanelGroup title="Paid by DoorDash, before and after">
          {[...around.stores, ...(around.rest ? [around.rest] : [])].map((s) => (
            <PanelRow key={s.store} label={s.store} value={usd(s.during.paid)}><Small rows={(["before", "during", "after"] as const).map((k) => ({ label: around.dates[k], sub: k === "during" ? "With the offer" : undefined, value: usd(s[k].paid) }))} /></PanelRow>
          ))}
        </PanelGroup>
      )}
      {paid && <FoodCost now={data.foodPct ?? FOOD_PCT} onChanged={onChanged} />}
    </DetailDrawer>
  );
}

function FoodCost({ now, onChanged }: { now: number; onChanged: () => void }) {
  const me = useMe();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    const n = Number(text);
    if (!(n >= 5 && n <= 80)) return setError("Enter a number from 5 to 80.");
    setBusy(true);
    setError("");
    try {
      await mc.setFoodPct(n);
      onChanged();
      setText(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    }
    setBusy(false);
  }
  return (
    <section className="mt-7">
      <h3 className="text-body-lg text-(--color-text-primary)">Food cost used</h3>
      {text === null ? (
        <div className="mt-2 flex min-h-9 items-center justify-between gap-3 text-body-md text-(--color-text-primary)">
          {now}% of menu price
          {me && allows(me, "editor") && <Button variant="outline" className="kf-button" onClick={() => setText(String(now))}>Change</Button>}
        </div>
      ) : (
        <form className="mt-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="flex flex-wrap items-center gap-2 text-body-md text-(--color-text-primary)">
            <Input autoFocus inputMode="decimal" aria-label="Food cost, % of menu price" aria-invalid={!!error} value={text} onChange={(e) => setText(e.target.value)} className="w-16" />
            <span className="flex-1 whitespace-nowrap">% of menu price</span>
            <Button type="button" variant="ghost" onClick={() => { setText(null); setError(""); }}>Cancel</Button>
            <Button type="submit" disabled={busy}>Save</Button>
          </div>
          {error && <p role="alert" className={`${red} mt-1.5 text-body-sm`}>{error}</p>}
        </form>
      )}
    </section>
  );
}

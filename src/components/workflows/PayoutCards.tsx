"use client";
// The top of Payout reconciliation: what reached the stores and what was taken off, what each app leaves of a dollar, and the check against the POS.
import { Button } from "@/components/shadcn/button";
import { AppLogo } from "@/components/moncafe/board/blocks";
import { addUp, PAYOUT_APPS, payoutShare, underLimit, type Checks, type PayoutLine, type PayoutSums } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { count, pct, perDollar, red, SplitBar, TopCard, TopCards, usd } from "./storePayoutParts";

/** A dollar as ten parts, filled as far as it reaches you. */
function TenParts({ of, bad }: { of: number; bad: boolean }) {
  return (
    <span aria-hidden className="mt-1.5 flex gap-1">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className="h-2.5 flex-1 overflow-hidden rounded-[3px] bg-(--gray-300)">
          <span className={cn("block h-full", bad ? "bg-(--color-danger-default)" : "bg-(--gray-1100)")} style={{ width: `${Math.max(0, Math.min(1, of * 10 - i)) * 100}%` }} />
        </span>
      ))}
    </span>
  );
}

/** `was`: the same number of days before, to compare with. */
export function PayoutCards({ lines, was, owed, inPos, onOrders }: { lines: PayoutLine[]; was: PayoutSums | null; /** DoorDash's, not paid yet. */ owed: number; inPos?: Checks["inPos"]; onOrders: () => void }) {
  const all = addUp(lines);
  const [now, then] = [payoutShare(all), was && payoutShare(was)];
  const moved = now !== null && then !== null ? Math.round(now * 1000) - Math.round(then * 1000) : 0;
  const apps = PAYOUT_APPS.map((app) => ({ app, of: payoutShare(addUp(lines.filter((l) => l.app === app))) })).filter((a) => a.of !== null).sort((a, b) => a.of! - b.of!);
  const missing = inPos?.missing ?? [];
  return (
    <TopCards className={inPos ? "@2xl/top:grid-cols-[1.5fr_1fr_0.9fr] @4xl/top:grid-cols-[1.6fr_1fr_0.85fr]" : "@2xl/top:grid-cols-[1.6fr_1fr]"}>
      <TopCard
        title="Paid to you"
        big={usd(all.paid)}
        sub={
          <span className="flex flex-wrap gap-x-2.5">
            <span>{pct(now)} of {usd(all.sales)} in app sales</span>
            {moved !== 0 && <span className={moved < 0 ? red : "text-(--color-text-success)"}><span aria-hidden>{moved < 0 ? "▼" : "▲"}</span> {moved < 0 ? "Down" : "Up"} from {pct(then)}</span>}
            {Math.round(owed / 100) > 0 && <span className="w-full">{usd(owed)} of it is still to come from DoorDash</span>}
          </span>
        }
      >
        <SplitBar parts={[{ label: "Paid to you", amount: all.paid }, { label: "Commission", amount: -all.commission, less: true }, { label: "Offers", amount: -all.promos, less: true }, { label: "Ads", amount: -all.ads, less: true }, { label: "Other", amount: -(all.refunds + all.other), less: true }]} />
      </TopCard>
      <TopCard title="You get, from each $1">
        <ul className="space-y-4">
          {apps.map((a) => (
            <li key={a.app}>
              <span className="flex items-center gap-2 text-body-md text-(--color-text-primary)">
                <AppLogo app={a.app} />
                <span className="flex-1">{a.app}</span>
                <span className={cn("text-body-lg tabular-nums", underLimit(a.of) && red)}>{perDollar(a.of!)}</span>
              </span>
              <TenParts of={a.of!} bad={underLimit(a.of)} />
            </li>
          ))}
        </ul>
      </TopCard>
      {inPos && (
        <TopCard title="Checked against POS" big={missing.length ? usd(missing.reduce((n, x) => n + x.amount, 0)) : `${count(inPos.found)}`} sub={missing.length ? `${missing.length} ${missing.length === 1 ? "order" : "orders"} at ${inPos.store} not in the payouts` : `orders at ${inPos.store} match`}>
          <Button variant="outline" className="kf-button" onClick={onOrders}>{missing.length ? `See the ${missing.length} ${missing.length === 1 ? "order" : "orders"}` : "See what was checked"}</Button>
        </TopCard>
      )}
    </TopCards>
  );
}

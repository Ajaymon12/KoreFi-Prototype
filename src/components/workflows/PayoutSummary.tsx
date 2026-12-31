"use client";
// The answer first, on Home and at the top of Store payouts: what reached the stores and from which app, what was taken
// off on the way, and what was sold. The first card is the biggest; the other two explain it.
import { reportCard } from "@/components/finance/reportParts";
import { AppLogo } from "@/components/moncafe/board/blocks";
import { addUp, dayRange, PAYOUT_APPS, PAYOUT_LIMIT, payoutShare, share, underLimit, weeksIn, type PayoutLine, type PayoutSums, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { count, pct, quiet, usd } from "./storePayoutParts";

/** `at`: a line across the bar, as a share of it. */
export function Bar({ of, at, className }: { of: number; at?: number; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block h-1.5 rounded-circle bg-(--gray-300)", className)}>
      <span className="block h-full rounded-circle bg-(--gray-800)" style={{ width: `${Math.max(0, Math.min(1, of)) * 100}%` }} />
      {at !== undefined && <span className="absolute -inset-y-1 w-0.5 bg-(--color-text-primary)" style={{ left: `${at * 100}%` }} />}
    </span>
  );
}

function BarRows({ rows }: { rows: { name: React.ReactNode; key: string; of: number; amount: string; bad?: boolean }[] }) {
  return (
    <ul className="mt-auto space-y-2.5 pt-5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[104px_minmax(24px,1fr)_60px_46px] items-center gap-x-3 text-body-md text-(--color-text-primary) tabular-nums">
          <span className="truncate">{r.name}</span>
          <Bar of={r.of} />
          <span className={cn(quiet, "text-right")}>{r.amount}</span>
          <span className={cn("text-right font-medium", r.bad && "text-(--color-text-danger)")}>{pct(r.of)}</span>
        </li>
      ))}
    </ul>
  );
}

/** `lines`: the period's. `every`: all there is, for the weeks. `was`: the time before, to compare with. */
export function PayoutSummary({ lines, every, period, from, to, was, days, owed = 0 }: { /** What DoorDash hasn't paid yet (unpaidIn). */ owed?: number; lines: PayoutLine[]; every: PayoutLine[]; period: { from: string; to: string }; from: string; to: string; was?: PayoutSums | null; /** "the 28 days before" */ days?: string | null }) {
  const all = addUp(lines);
  const [now, then] = [payoutShare(all), was ? payoutShare(was) : null];
  const moved = now !== null && then !== null ? Math.round(now * 1000) - Math.round(then * 1000) : null;
  const apps = PAYOUT_APPS.map((app) => ({ app, s: addUp(lines.filter((l) => l.app === app)) })).filter((x) => x.s.sales > 0);
  const cut = (n: number) => ({ of: share(-n, all) ?? 0, amount: usd(-n) });
  const weeks = weeksIn(from, to).map((w) => ({ ...w, sales: addUp(every.filter((l) => l.date >= w.from && l.date <= w.to)).sales }));
  const most = Math.max(...weeks.map((w) => w.sales), 1);
  const cell = "flex min-w-0 flex-col border-(--color-border-default) p-5 not-first:border-t @xl/cards:first:col-span-2 @xl/cards:last:border-l @4xl/cards:first:col-span-1 @4xl/cards:not-first:border-t-0 @4xl/cards:not-first:border-l";
  const change = was && was.sales > 0 && days ? all.sales / was.sales - 1 : null;

  return (
    <section aria-label={`Payouts, ${dayRange(period.from, period.to)}`} className="@container/cards">
      <div className="kf-surface grid overflow-hidden @xl/cards:grid-cols-2 @4xl/cards:grid-cols-[1.25fr_1.1fr_1fr]">
        <div className={cell}>
          <h2 className="text-body-lg font-medium text-(--color-text-primary)">Paid to you</h2>
          <p className="mt-1 text-[48px] leading-[56px] tracking-[-0.02em] text-(--color-text-primary) tabular-nums">{pct(now)}</p>
          <p className="text-body-md text-(--color-text-secondary)">
            {usd(all.paid)} of {usd(all.sales)} sold{Math.round(owed / 100) > 0 && `, ${usd(owed)} not paid yet by DoorDash`}
            {moved !== null && days && <span className={cn("block", moved < 0 ? "text-(--red-1100)" : moved > 0 && "text-(--green-1100)")}>{moved ? `${moved < 0 ? "Down" : "Up"} from ${pct(then)} in ${days}` : `Same as ${days}`}</span>}
          </p>
          <BarRows rows={apps.map(({ app, s }) => ({ key: app, name: <span className="flex items-center gap-2"><AppLogo app={app} />{app}</span>, of: payoutShare(s) ?? 0, amount: usd(s.paid), bad: underLimit(payoutShare(s)) }))} />
        </div>
        <div className={cell}>
          <h2 className={reportCard.title}>Taken off</h2>
          <p className={cn(reportCard.big, "mt-1")}>{pct(share(all.sales - all.paid, all))}</p>
          <p className={reportCard.sub}>{usd(all.sales - all.paid)} before it reached you</p>
          <BarRows
            rows={[
              { key: "commission", name: "Commission", ...cut(all.commission) },
              { key: "promos", name: "Promos", ...cut(all.promos) },
              { key: "ads", name: "Ads", ...cut(all.ads) },
              { key: "rest", name: "Refunds, other", ...cut(all.refunds + all.other) },
            ]}
          />
        </div>
        <div className={cell}>
          <h2 className={reportCard.title}>Sales</h2>
          <p className={cn(reportCard.big, "mt-1")}>{usd(all.sales)}</p>
          <p className={reportCard.sub}>
            {count(all.orders)} orders{change !== null && `, ${Math.abs(change) < 0.0005 ? "the same as" : `${change > 0 ? "up" : "down"} ${Math.abs(change * 100).toFixed(1)}% on`} ${days}`}
          </p>
          {weeks.length > 1 && (
            <div className="mt-auto pt-5">
              <div role="img" aria-label={`Sales each week, from ${usd(weeks[0].sales)} to ${usd(weeks.at(-1)!.sales)}`} className="flex h-20 items-end gap-1">
                {weeks.map((w) => (
                  <span key={w.from} title={`${dayRange(w.from, w.to)}: ${usd(w.sales)}`} className={cn("flex-1 rounded-t-[3px]", w.from <= period.to && w.to >= period.from ? "bg-(--brand-900)" : "bg-(--gray-500)")} style={{ height: `${Math.max(3, (w.sales / most) * 100)}%` }} />
                ))}
              </div>
              <p className={cn(quiet, "mt-1.5 flex justify-between")}>
                <span>{dayRange(weeks[0].from, weeks[0].from)}</span>
                <span>Sales each week</span>
                <span>{dayRange(weeks.at(-1)!.to, weeks.at(-1)!.to)}</span>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** DoorDash orders with no payout date yet, when the reports were made. */
export const unpaidIn = (data: StorePayouts, from: string, to: string, has: (store: string) => boolean = () => true) =>
  (data.extras?.unpaid ?? []).filter((x) => has(x.store) && x.date >= from && x.date <= to).reduce((n, x) => n + x.amount, 0);

export const LIMIT = `${PAYOUT_LIMIT * 100}%`;

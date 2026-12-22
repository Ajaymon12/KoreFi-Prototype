import type { SalesSummary } from "@/lib/moncafe/sales";
import { count, day, money } from "./SalesUpload";

/** A first look at the uploaded sales: at the end of setup, and on the dashboard. */
export function SalesLook({ s }: { s: SalesSummary }) {
  return (
    <div className="flex flex-col gap-6 text-body-md">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
        <Stat label="Gross sales" value={money(s.totals.gross)} sub={`over ${count(s.days, "day")}`} />
        <Stat label="Net sales" value={money(s.totals.gross - s.totals.discounts - s.totals.refunds)} sub="after discounts and refunds" />
        <Stat label="Average day" value={money(s.totals.gross / s.days)} sub="gross sales" />
        <Stat label="Best day" value={money(s.best.gross)} sub={day(s.best.date)} />
      </dl>
      <Bars title="By outlet" list={s.outlets} />
      <Bars title="By channel" list={s.channels} />
    </div>
  );
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="min-w-0">
    <dt className="text-body-sm text-(--color-text-secondary)">{label}</dt>
    <dd className="text-subtitle-md font-medium break-words tabular-nums">{value}</dd>
    <dd className="text-body-sm text-(--color-text-secondary)">{sub}</dd>
  </div>
);

const BARS = 8;
/** Gross sales side by side, biggest first. */
function Bars({ title, list }: { title: string; list: { name: string; gross: number }[] }) {
  const most = Math.max(...list.map((x) => x.gross), 1);
  const total = list.reduce((n, x) => n + x.gross, 0);
  return (
    <section aria-label={title}>
      <h3 className="mb-2 font-medium">{title}</h3>
      <ul className="space-y-2.5">
        {list.slice(0, BARS).map((x) => (
          <li key={x.name}>
            <div className="flex justify-between gap-4">
              <span className="min-w-0 truncate">{x.name}</span>
              <span className="shrink-0 tabular-nums">
                {money(x.gross)}
                {total > 0 && list.length > 1 && <span className="ml-2 text-(--color-text-secondary)">{Math.round((x.gross / total) * 100)}%</span>}
              </span>
            </div>
            <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-small bg-black/8 dark:bg-white/10">
              <div className="h-full rounded-small bg-(--color-primary)" style={{ width: `${Math.max(0, (x.gross / most) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {list.length > BARS && <p className="mt-2 text-body-sm text-(--color-text-secondary)">and {list.length - BARS} more</p>}
    </section>
  );
}

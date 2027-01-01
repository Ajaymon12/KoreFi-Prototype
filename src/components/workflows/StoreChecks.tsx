"use client";
// The Alerts agent's dashboard: days that were far from usual. Home shows the newest week's (HomeChecks).
import { Section } from "@/components/moncafe/board/blocks";
import { Note } from "@/components/mvp3/pageParts";
import { dayRange, plusDays, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { alertLines, alertsBetween, MONTH } from "@/lib/moncafe/storeReports";
import { StorePage, useStoreFilters } from "./StorePage";
import { quiet } from "./storePayoutParts";

const list = "kf-surface divide-y divide-(--color-border-default) overflow-hidden";
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function UnusualDaysDashboard({ data }: { data: StorePayouts }) {
  const { period, stores, filters } = useStoreFilters(data);
  const alerts = alertLines(alertsBetween(data, period.from, period.to).filter((a) => stores.has(a.store) || / stores$/.test(a.store)));
  const first = plusDays(data.from, MONTH);
  return (
    <StorePage title="Unusual days" filters={filters} from={`From the DoorDash, Uber Eats and Grubhub payout reports, ${dayRange(data.from, data.to)}.`}>
      <Section title={dayRange(period.from, period.to)}>
        {alerts.length ? (
          <ul className={list}>
            {alerts.map((a) => (
              <li key={`${a.date}|${a.title}|${a.kind}|${a.text}`} className="grid gap-x-6 gap-y-1 p-4 sm:grid-cols-[72px_1fr]">
                <span className="text-body-md text-(--color-text-secondary)">{dayRange(a.date, a.date)}</span>
                <div className="space-y-1">
                  <p className="text-body-md font-medium text-(--color-text-primary)">{a.title}: {a.kind.toLowerCase()}</p>
                  <p className="text-body-md text-(--color-text-secondary)">{upper(a.text)}.</p>
                  <p className="text-body-md text-(--color-text-primary)">{a.check}.</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Note title="Nothing unusual" text={period.to < first ? `Days are checked from ${dayRange(first, first)}, because a month of reports is needed first.` : "No store was far from its usual in this period."} />
        )}
        <p className={quiet}>
          Low sales: a store sold less than half its usual, or one app less than 30%, and at least $200 short. High ad spend: ads and offer fees at least 1.75 times the usual, and $40 more. Low payout: at least 12 points under the usual, on a day with $200 or more in sales. Usual sales are the last four of the same weekday; usual ads and payout are the last 28 days. Thanksgiving week and Dec 24–26 aren&apos;t checked.
        </p>
      </Section>
    </StorePage>
  );
}

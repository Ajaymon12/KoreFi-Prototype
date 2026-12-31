"use client";
// What to check: things to ask the apps about, days that were far from usual, and small charges. The first and last cover
// every report, whatever period is picked; the alerts follow the period.
import { CircleCheck, CircleHelp } from "lucide-react";
import { Section } from "@/components/moncafe/board/blocks";
import { Note } from "@/components/mvp3/pageParts";
import { AppName } from "@/components/ui/ReportTable";
import { findings, smallChecks } from "@/lib/moncafe/storeFindings";
import { dayRange, plusDays, type PayoutApp, type Period, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { alertLines, alertsBetween, MONTH } from "@/lib/moncafe/storeReports";
import { quiet, SOURCE } from "./storePayoutParts";

const list = "kf-surface divide-y divide-(--color-border-default) overflow-hidden";
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function StoreChecks({ data, period, stores }: { data: StorePayouts; period: Period; stores: Set<string> }) {
  const ask = findings(data);
  const small = smallChecks(data);
  const alerts = alertLines(alertsBetween(data, period.from, period.to).filter((a) => stores.has(a.store) || / stores$/.test(a.store)));
  const first = plusDays(data.from, MONTH);
  return (
    <div className="flex flex-col gap-6">
      {ask.length > 0 && (
        <Section title="To ask or test">
          <ol className={list}>
            {ask.map((f) => (
              <li key={f.title} className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-80 space-y-1">
                  <AppName source={SOURCE[f.app as PayoutApp]} name={f.app} />
                  <p className="text-body-lg font-medium text-(--color-text-primary)">{f.title}</p>
                  <p className="text-body-md text-(--color-text-secondary)">{f.why}</p>
                  <p className="text-body-md text-(--color-text-primary)">{f.ask}.</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[22px] leading-7 text-(--color-text-primary) tabular-nums">{f.amount}</p>
                  <p className={quiet}>{f.note}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className={quiet}>From all your reports, {dayRange(data.from, data.to)}.</p>
        </Section>
      )}

      <Section title={`Unusual days, ${dayRange(period.from, period.to)}`}>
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

      {small.length > 0 && (
        <Section title="Small charges and checks">
          <ul className={list}>
            {small.map((c) => (
              <li key={c.title} className="flex items-start gap-3 p-4">
                {c.ok ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-(--green-1100)" /> : <CircleHelp aria-hidden className="mt-0.5 size-4 shrink-0 text-(--color-text-secondary)" />}
                <div className="min-w-0 flex-1">
                  <p className="text-body-md font-medium text-(--color-text-primary)">{c.title}</p>
                  <p className="text-body-md text-(--color-text-secondary)">{c.text}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-body-md text-(--color-text-primary) tabular-nums">{c.amount}</p>
                  <p className={quiet}>{c.ok ? "Matches" : "To ask"}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

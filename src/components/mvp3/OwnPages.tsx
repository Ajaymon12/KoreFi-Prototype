"use client";
// The workspace pages whose sample version is drawn from demo reports, for a customer's own restaurant (Account.own):
// Home and Integrations show what KoreFi really has for them, or say what's missing.
import { useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Skeleton } from "@/components/shadcn/skeleton";
import { GoogleSheetsDetail } from "@/components/moncafe/GoogleSheetsDetail";
import { GoogleSheetsMark, SendblueMark, SetupNotice, TelegramMark } from "@/components/moncafe/parts";
import { Art, artOf, surface } from "@/components/moncafe/AgentsHome";
import { HomeChecks } from "@/components/workflows/HomeChecks";
import { count, pct, quiet, usd } from "@/components/workflows/storePayoutParts";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { PAYOUT_APPS, addUp, dayRange, payoutShare, share, weeksIn, type PayoutApp, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { againstUsual } from "@/lib/moncafe/storeFindings";
import { asset } from "@/lib/asset";
import { STORES_DASH } from "@/lib/mvp3/accounts";
import { cn } from "@/lib/utils";
import { useAgents } from "./AgentsProvider";
import { useAgentCards } from "./AgentsPage";
import { BrandMark } from "./BrandMark";
import { Note } from "./pageParts";
import { focusRing } from "./styles";

const more = cn("inline-flex items-center gap-1 rounded-medium text-body-md text-(--color-text-clickable) hover:underline", focusRing);
const h2 = "text-[18px] leading-7 text-(--color-text-primary)";

const hello = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const short = (cents: number) => `$${(cents / 100_000).toFixed(1)}k`;

/** The newest whole week the reports cover: what the apps paid, what to check, three figures, then the weeks before it. */
function Glance({ data }: { data: StorePayouts }) {
  const { dashboards } = useAgents();
  const me = useMe();
  const has = (id: string) => dashboards.some((d) => d.id === id);
  const weeks = weeksIn(data.from, data.to).slice(-8);
  const week = weeks.at(-1) ?? { from: data.from, to: data.to };
  const sums = weeks.map((w) => addUp(data.lines.filter((l) => l.date >= w.from && l.date <= w.to)));
  const s = sums.at(-1) ?? addUp(data.lines);
  const usual = againstUsual(data.lines, week.from, week.to, data.from);
  const most = Math.max(...sums.map((x) => x.paid), 1);
  const first = me?.name.trim().split(/\s+/)[0];
  const change = usual === null ? 0 : Math.round(usual * 100);
  const figures = [
    { label: "Paid to you", value: usd(s.paid), sub: `${pct(payoutShare(s))} of app sales` },
    { label: "App sales", value: usd(s.sales), sub: usual === null ? `${count(s.orders)} orders` : change === 0 ? "Same as usual" : `${Math.abs(change)}% ${change < 0 ? "less" : "more"} than usual` },
    { label: "Spent on promos", value: usd(-(s.promos + s.ads)), sub: `${pct(share(-(s.promos + s.ads), s))} of app sales` },
  ];

  return (
    <div className="@container/home space-y-8">
      <header className="relative flex min-h-40 items-center gap-6 overflow-hidden rounded-[16px] bg-[#fff1e7] px-7 dark:bg-(--brand-200) py-6">
        <Art name="korefi" size={104} />
        <div className="relative z-10 min-w-0 flex-1">
          <h1 className="text-[32px] leading-[38px] text-(--color-text-primary)">{hello()}{first && `, ${first}`}</h1>
          <p className="mt-1.5 text-body-lg text-(--color-text-primary)">The apps paid you {usd(s.paid)} last week, {dayRange(week.from, week.to)}.</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" src={asset("/agents/taco-shops.svg")} className="absolute right-3 bottom-0 hidden w-40 @2xl/home:block @3xl/home:w-[285px]" />
      </header>

      <HomeChecks data={data} week={week} alerts={has("dash-alerts")} />

      <section aria-label="The week in figures" className="kf-surface grid divide-(--color-border-default) max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        {figures.map((f) => (
          <div key={f.label} className="p-5">
            <p className={quiet}>{f.label}</p>
            <p className="text-[32px] leading-[46px] text-(--color-text-primary) tabular-nums">{f.value}</p>
            <p className={quiet}>{f.sub}</p>
          </div>
        ))}
      </section>

      {weeks.length > 1 && (
        <section aria-labelledby="weeks-h" className="space-y-2.5">
          <div className="flex items-end justify-between gap-4">
            <h2 id="weeks-h" className={h2}>Paid to you each week</h2>
            {has(STORES_DASH) && <Link href={`/dashboard?id=${STORES_DASH}`} className={cn("rounded-medium text-body-md text-(--color-text-secondary) hover:text-(--color-text-primary)", focusRing)}>See payout</Link>}
          </div>
          <ol className="kf-surface flex justify-between gap-2 px-6 py-5">
            {weeks.map((w, i) => {
              const last = i === weeks.length - 1;
              return (
                <li key={w.from} title={`${dayRange(w.from, w.to)}: ${usd(sums[i].paid)}`} className={cn("flex flex-1 flex-col items-center gap-2 text-body-sm tabular-nums", last ? "text-(--color-text-primary)" : "text-(--color-text-secondary)")}>
                  <span className="flex h-28 flex-col items-center justify-end gap-1.5">
                    {short(sums[i].paid)}
                    <span aria-hidden className={cn("w-3.5 rounded-[3px]", last ? "bg-(--gray-1200)" : "bg-(--gray-800)")} style={{ height: Math.max(3, (Math.max(0, sums[i].paid) / most) * 88) }} />
                  </span>
                  {dayRange(w.from, w.from)}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}

export function OwnHome() {
  const router = useRouter();
  const agents = useAgentCards().filter((c) => c.kind === "live");
  const payouts = useMc(() => mc.storePayouts());
  const setup = useMc(() => mc.setup());
  // A restaurant that has just joined starts with setup. Once they've done or skipped any of it, Home stays.
  const fresh = !!setup.data && !setup.data.skipped && !setup.data.done.length && !setup.data.outlets.length;
  useEffect(() => {
    if (fresh) router.replace("/welcome");
  }, [fresh, router]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[944px] flex-col gap-8 px-4 py-6 sm:px-8 lg:py-10">
        {payouts.data ? (
          <Glance data={payouts.data} />
        ) : (
          <>
            <h1 className="sr-only">Home</h1>
            {payouts.error ? <SetupNotice error={payouts.error.message} /> : payouts.loading ? <Skeleton className="h-72 w-full rounded-large" /> : <Note title="No figures yet" text="What the delivery apps paid each store shows up here once your payout reports are in." />}
          </>
        )}
        {/* With reports, the week is the page. The agents are in the menu. */}
        {!payouts.data && !payouts.loading && (
          <section aria-labelledby="agents-h" className="space-y-3">
            <div className="flex items-end justify-between gap-4">
              <h2 id="agents-h" className={h2}>Your agents</h2>
              <Link href="/agents" className={more}>All agents <ArrowUpRight aria-hidden className="size-4" /></Link>
            </div>
            {agents.length ? (
              <ul className="grid gap-4 sm:grid-cols-2">
                {agents.map((a) => (
                  <li key={a.id} className={cn(surface, "relative flex items-center gap-4 rounded-large p-5 transition-[border-color,box-shadow] hover:border-(--color-border-darker)")}>
                    <Art name={artOf(a)} size={52} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/agent?id=${a.id}`} className="block truncate text-body-lg font-medium text-(--color-text-primary) outline-none after:absolute after:inset-0 after:rounded-large focus-visible:after:outline-2 focus-visible:after:outline-(--color-focus-primary)">{a.title}</Link>
                      <p className="truncate text-body-sm text-(--color-text-secondary)">{a.meta.replace(/^Telegram · /, "")}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Note title="No agents running yet" text="An agent shows up here once it’s published." />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

const APP_IDS: Record<PayoutApp, "doordash" | "ubereats" | "grubhub"> = { DoorDash: "doordash", "Uber Eats": "ubereats", Grubhub: "grubhub" };

type Item = { id: string; mark: React.ReactNode; name: string; blurb: string; on: string | null; href?: string };
function Items({ title, items }: { title: string; items: Item[] }) {
  return (
    <section>
      <h2 className="px-2 text-subtitle-xs tracking-wide text-(--color-text-tertiary) uppercase">{title}</h2>
      <ul className="mt-1 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {items.map((i) => {
          const body = (
            <>
              {i.mark}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-md font-medium text-(--color-text-primary)">{i.name}</span>
                <span className="block truncate text-body-sm text-(--color-text-secondary)">{i.blurb}</span>
              </span>
              {i.on && (
                <span className="inline-flex items-center gap-1.5 text-body-sm whitespace-nowrap text-(--color-text-success)">
                  <span className="size-1.5 rounded-circle bg-(--color-success-default)" />
                  {i.on}
                </span>
              )}
              {i.href && <ChevronRight aria-hidden className="size-4 shrink-0 text-(--color-text-tertiary)" />}
            </>
          );
          const look = "flex w-full items-center gap-3.5 rounded-large px-2 py-3";
          return <li key={i.id}>{i.href ? <Link href={i.href} className={cn(look, focusRing, "transition-colors hover:bg-(--color-neutral-lightest)")}>{body}</Link> : <div className={look}>{body}</div>}</li>;
        })}
      </ul>
    </section>
  );
}

export function OwnIntegrations() {
  const router = useRouter();
  const app = useSearchParams().get("app");
  const payouts = useMc(() => mc.storePayouts());
  const setup = useMc(() => mc.setup());
  const conns = useMc(() => mc.connections(), "", "connections");
  const failed = payouts.error ?? setup.error ?? conns.error;
  const sheets = conns.data?.filter((c) => c.piece === "google-sheets").length ?? 0;
  const m = setup.data?.messaging;
  const last = (a: PayoutApp) => payouts.data?.lines.filter((l) => l.app === a).reduce((d, l) => (l.date > d ? l.date : d), "") ?? "";
  return (
    <>
      <PageHeader title="Integrations" />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {app === "google-sheets" ? (
          <GoogleSheetsDetail onBack={() => router.push("/integrations")} />
        ) : (
          <div className="mx-auto w-full max-w-[880px] space-y-8 px-4 py-6 sm:px-6">
            <p className="text-body-md text-(--color-text-secondary)">What your agents and dashboards read from, and where they message you.</p>
            {failed && <SetupNotice error={failed.message} />}
            <Items
              title="Delivery apps"
              items={PAYOUT_APPS.map((a) => ({ id: a, mark: <BrandMark id={APP_IDS[a]} name={a} />, name: a, blurb: !payouts.data && payouts.loading ? "" : last(a) ? "KoreFi adds your payout reports" : "No payout reports yet", on: last(a) ? `Reports to ${dayRange(last(a), last(a))}` : null }))}
            />
            <Items
              title="Messages"
              items={[
                { id: "telegram", mark: <TelegramMark />, name: "Telegram", blurb: "Results and questions, by message", on: m?.telegram?.chat ? "Connected" : null, href: "/welcome" },
                { id: "sendblue", mark: <SendblueMark />, name: "Sendblue", blurb: "The same, by iMessage and SMS", on: m?.sendblue ? "Connected" : null, href: "/welcome" },
              ]}
            />
            <Items title="Files" items={[{ id: "sheets", mark: <GoogleSheetsMark />, name: "Google Sheets", blurb: "A sheet for each agent to read", on: sheets ? (sheets === 1 ? "1 sheet" : `${sheets} sheets`) : null, href: "/integrations?app=google-sheets" }]} />
          </div>
        )}
      </div>
    </>
  );
}

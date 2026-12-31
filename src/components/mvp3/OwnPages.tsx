"use client";
// The workspace pages whose sample version is drawn from demo reports, for a customer's own restaurant (Account.own):
// Home and Integrations show what KoreFi really has for them, or say what's missing.
import { useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ChevronRight, Megaphone, TrendingDown, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Skeleton } from "@/components/shadcn/skeleton";
import { GoogleSheetsDetail } from "@/components/moncafe/GoogleSheetsDetail";
import { GoogleSheetsMark, SendblueMark, SetupNotice, TelegramMark } from "@/components/moncafe/parts";
import { Art, artOf, surface } from "@/components/moncafe/AgentsHome";
import { LIMIT, PayoutSummary, unpaidIn } from "@/components/workflows/PayoutSummary";
import { mc, useMc } from "@/lib/moncafe/client";
import { PAYOUT_APPS, addUp, before, dayRange, payoutShare, periodsFor, underLimit, type PayoutApp, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { alertLines, alertsBetween } from "@/lib/moncafe/storeReports";
import { OWN_DASHES, STORES_DASH } from "@/lib/mvp3/accounts";
import { cn } from "@/lib/utils";
import { useAccount } from "./AccountSwitcher";
import { useAgents } from "./AgentsProvider";
import { useAgentCards } from "./AgentsPage";
import { BrandMark } from "./BrandMark";
import { Note } from "./pageParts";
import { focusRing } from "./styles";

const more = cn("inline-flex items-center gap-1 rounded-medium text-body-md text-(--color-text-clickable) hover:underline", focusRing);
const h2 = "text-[20px] leading-7 text-(--color-text-primary)";
/** Alerts shown on Home before "See all". */
const SHOWN = 5;

function Heading({ id, title, sub, href, link }: { id: string; title: string; sub?: string; href?: string; link?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div>
        <h2 id={id} className={h2}>{title}</h2>
        {sub && <p className="text-body-md text-(--color-text-secondary)">{sub}</p>}
      </div>
      {href && <Link href={href} className={more}>{link} <ArrowUpRight aria-hidden className="size-4" /></Link>}
    </div>
  );
}

/** What needs a look, in one line, then the money, then the days that were far from usual. */
function Glance({ data, name }: { data: StorePayouts; name: string }) {
  const { dashboards } = useAgents();
  const has = (id: string) => dashboards.some((d) => d.id === id);
  const p = periodsFor(data.from, data.to)[0];
  const prev = before(p, data.from);
  const within = (x: { from: string; to: string }) => data.lines.filter((l) => l.date >= x.from && l.date <= x.to);
  const lines = within(p);
  const stores = [...Map.groupBy(lines, (l) => l.store).values()].map((ls) => payoutShare(addUp(ls)));
  const low = stores.filter(underLimit).length;
  // The Alerts agent finds these, so they're here once it has run.
  const alerts = has("dash-alerts") ? alertLines(alertsBetween(data, p.from, p.to)) : [];
  const known = new Set(data.stores.map((s) => s.name));

  return (
    <>
      <header className="flex items-center gap-6">
        <Art name="korefi" size={68} />
        <div className="min-w-0">
          <p className="text-body-md font-medium text-(--color-text-secondary)">{name}</p>
          <h1 className="mt-1 text-[26px] leading-[1.2] tracking-[-0.02em] text-(--color-text-primary)">{low ? `${low} of your ${stores.length} stores were paid under ${LIMIT}.` : `All ${stores.length} stores were paid ${LIMIT} or more.`}</h1>
        </div>
      </header>

      <section aria-labelledby="money-h" className="space-y-3">
        <Heading id="money-h" title="Delivery payouts" sub={`${p.label}, ${dayRange(p.from, p.to)}`} href={has(STORES_DASH) ? `/dashboard?id=${STORES_DASH}` : undefined} link="Store by store" />
        <PayoutSummary lines={lines} every={data.lines} period={p} from={data.from} to={data.to} was={prev && addUp(within(prev))} days={prev && "the 4 weeks before"} owed={unpaidIn(data, p.from, p.to)} />
      </section>

      {alerts.length > 0 && (
        <section aria-labelledby="check-h" className="space-y-3">
          <Heading id="check-h" title="Want to check" sub="Days that were far from that store’s usual, newest first" href={alerts.length > SHOWN ? "/dashboard?id=dash-alerts" : undefined} link={`See all ${alerts.length}`} />
          <ul className="kf-surface divide-y divide-(--color-border-default) overflow-hidden">
            {alerts.slice(0, SHOWN).map((a) => {
              const Icon = KIND[a.kind];
              const body = (
                <>
                  <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-medium bg-(--red-200) text-(--red-1100)"><Icon className="size-[18px]" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body-md font-medium text-(--color-text-primary)">{a.title}: {a.kind.toLowerCase()}</span>
                    <span className="line-clamp-2 text-body-md text-(--color-text-secondary)">{a.text.charAt(0).toUpperCase() + a.text.slice(1)}</span>
                  </span>
                  <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{dayRange(a.date, a.date)}</span>
                </>
              );
              const look = "flex items-center gap-4 px-5 py-3.5";
              // One store opens its own panel. Several at once are on the Alerts agent's dashboard.
              const to = known.has(a.title) ? (has(STORES_DASH) ? `/dashboard?id=${STORES_DASH}&store=${encodeURIComponent(a.title)}` : null) : "/dashboard?id=dash-alerts";
              return (
                <li key={`${a.date}|${a.title}|${a.kind}|${a.text}`}>
                  {to ? <Link href={to} className={cn(look, focusRing, "transition-colors hover:bg-(--color-neutral-lightest)")}>{body}<ChevronRight aria-hidden className="size-4 shrink-0 text-(--color-text-tertiary)" /></Link> : <div className={look}>{body}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
const KIND = { "Low sales": TrendingDown, "High ad spend": Megaphone, "Low payout": Wallet };

export function OwnHome() {
  const router = useRouter();
  const { account } = useAccount();
  const { dashboards } = useAgents();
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
      <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-10 px-4 py-6 sm:px-8 lg:py-10">
        {payouts.data ? (
          <Glance data={payouts.data} name={account.name} />
        ) : (
          <>
            <h1 className="sr-only">Home</h1>
            {payouts.error ? <SetupNotice error={payouts.error.message} /> : payouts.loading ? <Skeleton className="h-72 w-full rounded-large" /> : <Note title="No figures yet" text="What the delivery apps paid each store shows up here once your payout reports are in." />}
          </>
        )}
        <section aria-labelledby="agents-h" className="space-y-3">
          <Heading id="agents-h" title="Your agents" href="/agents" link="All agents" />
          {agents.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {agents.map((a) => {
                const own = OWN_DASHES.find((d) => d.workflow === a.id);
                const dash = own && dashboards.find((d) => d.id === own.id);
                return (
                  <li key={a.id} className={cn(surface, "relative flex items-center gap-4 rounded-large p-5 transition-[border-color,box-shadow] hover:border-(--color-border-darker) hover:shadow-[0_10px_26px_rgb(74_52_42/0.1)]")}>
                    <Art name={artOf(a)} size={52} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/agent?id=${a.id}`} className="block truncate text-body-lg font-medium text-(--color-text-primary) outline-none after:absolute after:inset-0 after:rounded-large focus-visible:after:outline-2 focus-visible:after:outline-(--color-focus-primary)">{a.title}</Link>
                      <p className="truncate text-body-sm text-(--color-text-secondary)">{a.meta.replace(/^Telegram · /, "")}</p>
                      {/* Above the card's own link. */}
                      {dash ? <Link href={`/dashboard?id=${dash.id}`} className={cn(more, "relative z-10 mt-1")}>{dash.title} <ArrowUpRight aria-hidden className="size-4" /></Link> : <p className="mt-1 text-body-sm text-(--color-text-secondary)">Its dashboard shows after the first run</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Note title="No agents running yet" text="An agent shows up here once it’s published." />
          )}
        </section>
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

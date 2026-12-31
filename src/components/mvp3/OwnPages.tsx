"use client";
// The workspace pages whose sample version is drawn from demo reports, for a customer's own restaurant (Account.own):
// Home, P&L and Integrations show what KoreFi really has for them, or say what's missing.
import { useEffect } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ChevronRight, LayoutGrid } from "lucide-react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { GoogleSheetsDetail } from "@/components/moncafe/GoogleSheetsDetail";
import { GoogleSheetsMark, SendblueMark, SetupNotice, TelegramMark } from "@/components/moncafe/parts";
import { pct } from "@/components/workflows/storePayoutParts";
import { mc, useMc } from "@/lib/moncafe/client";
import { PAYOUT_APPS, addUp, dayRange, payoutShare, periodsFor, underLimit, type PayoutApp, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { STORES_DASH } from "@/lib/mvp3/accounts";
import { cn } from "@/lib/utils";
import { AgentAvatar } from "./AgentAvatar";
import { useAgents } from "./AgentsProvider";
import { useAgentCards } from "./AgentsPage";
import { BrandMark } from "./BrandMark";
import { Note, Section, StatTiles, card } from "./pageParts";
import { focusRing } from "./styles";

/** Payout amounts are kept in cents. */
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n / 100)).toLocaleString("en-US")}`;
const row = cn("group flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-(--color-neutral-lightest)", focusRing);
const more = cn("inline-flex items-center gap-1 rounded-medium text-body-md text-(--color-text-clickable) hover:underline", focusRing);

function Row({ href, mark, title, sub }: { href: string; mark: React.ReactNode; title: string; sub: string }) {
  return (
    <li>
      <Link href={href} className={row}>
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-md font-medium text-(--color-text-primary)">{title}</span>
          <span className="block truncate text-body-sm text-(--color-text-secondary)">{sub}</span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-(--color-text-tertiary)" />
      </Link>
    </li>
  );
}

function Glance({ data }: { data: StorePayouts }) {
  const router = useRouter();
  const p = periodsFor(data.from, data.to)[0];
  const lines = data.lines.filter((l) => l.date >= p.from && l.date <= p.to);
  const all = addUp(lines);
  const stores = [...new Set(lines.map((l) => l.store))].map((s) => payoutShare(addUp(lines.filter((l) => l.store === s))));
  const low = stores.filter(underLimit).length;
  const open = { onOpen: () => router.push(`/dashboard?id=${STORES_DASH}`), hint: "By store" };
  return (
    <StatTiles
      caption={`Delivery payouts, ${p.label.toLowerCase()} (${dayRange(p.from, p.to)})`}
      stats={[
        { label: "Payout %", value: pct(payoutShare(all)), sub: "of delivery sales reached you", ...open },
        { label: "Paid to stores", value: usd(all.paid), sub: `on ${usd(all.sales)} of sales`, ...open },
        { label: "Stores under 60%", value: `${low} of ${stores.length}`, sub: "stores with payout reports", tone: low ? "danger" : undefined, ...open },
      ]}
    />
  );
}

export function OwnHome() {
  const router = useRouter();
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
      <div className="mx-auto w-full max-w-[1080px] space-y-10 px-4 py-6 sm:p-8">
        <section aria-labelledby="glance-h">
          <h1 id="glance-h" className="sr-only">Home</h1>
          {payouts.error ? <SetupNotice error={payouts.error.message} /> : payouts.data ? <Glance data={payouts.data} /> : payouts.loading ? <Skeleton className="h-40 w-full rounded-large" /> : <Note title="No figures yet" text="What the delivery apps paid each store shows up here once your payout reports are in." />}
        </section>
        <Section id="agents" title="Your agents" aside={<Link href="/agents" className={more}>All agents <ArrowUpRight aria-hidden className="size-4" /></Link>}>
          {agents.length ? (
            <ul className={cn(card, "divide-y divide-(--color-border-default) overflow-hidden")}>
              {agents.map((a) => <Row key={a.id} href={`/agent?id=${a.id}`} mark={<AgentAvatar agent={a.agent ?? "operations"} size={40} />} title={a.title} sub={a.meta.replace(/^Telegram · /, "")} />)}
            </ul>
          ) : (
            <Note title="No agents running yet" text="An agent shows up here once it’s published." />
          )}
        </Section>
        <Section id="dash" title="Your dashboards">
          <ul className={cn(card, "divide-y divide-(--color-border-default) overflow-hidden")}>
            {dashboards.map((d) => (
              <Row key={d.id} href={`/dashboard?id=${d.id}`} mark={<span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-medium bg-(--gray-300) text-(--color-text-secondary)"><LayoutGrid className="size-[18px]" /></span>} title={d.title} sub={d.updated} />
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

export function OwnPnl() {
  return (
    <>
      <PageHeader title="P&L" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[460px] flex-col items-center px-6 py-20 text-center">
          <h2 className="text-subtitle-lg font-medium text-(--color-text-primary)">Your P&amp;L isn’t ready yet</h2>
          <p className="mt-2 text-balance text-body-md text-(--color-text-secondary)">It needs your in-store sales and your food, staff and rent costs, and KoreFi doesn’t have those yet. What the delivery apps paid each store is in your dashboards.</p>
          <Button asChild variant="outline" className="mt-6"><Link href="/dashboards">Open dashboards</Link></Button>
        </div>
      </div>
    </>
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

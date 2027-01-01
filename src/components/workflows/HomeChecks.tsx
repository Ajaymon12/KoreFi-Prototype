"use client";
// "What to check" on Home: things to ask the apps, the newest week's unusual days, and small amounts. A row says what and how much; the rest opens in the side panel.
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { CountTabs } from "@/components/ui/CountTabs";
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { inset } from "@/components/mvp3/pageParts";
import { costsMost, findings, smallChecks } from "@/lib/moncafe/storeFindings";
import { addUp, dayRange, PAYOUT_APPS, payoutShare, underLimit, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { alertsBetween, type Alert } from "@/lib/moncafe/storeReports";
import { cn } from "@/lib/utils";
import { AppLabel, COSTS, costRows } from "./StorePanel";
import { PanelGroup, PanelRow, PanelTop, pct, quiet, usd } from "./storePayoutParts";

type Item = {
  id: string; title: string; sub: string; amount: string; note: string;
  /** What opens: `big` with a line under it, what stood out, the parts behind it, and what to do. */
  panel: { title: string; meta: string; label: string; big: string; bad?: boolean; line?: string; finding?: string; group?: string; rows?: { label: React.ReactNode; value: string }[]; todo?: string };
};
type Tab = "ask" | "days" | "small";

const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

function toAsk(data: StorePayouts, week: { from: string; to: string }): Item[] {
  const all = dayRange(data.from, data.to);
  const out = findings(data).map((f): Item => ({ id: f.title, title: f.short.title, sub: f.short.sub, amount: f.amount, note: f.short.note, panel: { title: f.short.title, meta: `${f.app} · ${all}`, label: f.short.note, big: f.amount, finding: f.title, line: undefined, group: "Why", rows: [{ label: f.why, value: "" }], todo: f.ask } }));
  // The store that was paid the least of its sales last week, when it's under the limit.
  const lines = data.lines.filter((l) => l.date >= week.from && l.date <= week.to);
  const low = [...Map.groupBy(lines, (l) => l.store)].map(([store, ls]) => ({ store, ls, s: addUp(ls) })).filter((x) => x.s.sales > 0).sort((a, b) => payoutShare(a.s)! - payoutShare(b.s)!)[0];
  const most = low && underLimit(payoutShare(low.s)) ? costsMost(low.ls, lines) : null;
  if (low && most) {
    const cost = -addUp(low.ls.filter((l) => l.app === most.app))[most.key];
    out.push({
      id: "lowest", title: `Look at ${most.app} ${most.label} at ${low.store}`, sub: `Paid ${pct(payoutShare(low.s))} of sales, your lowest store`, amount: usd(cost), note: `${most.app} ${most.label}`,
      panel: { title: low.store, meta: dayRange(week.from, week.to), label: "Paid to you", big: pct(payoutShare(low.s)), bad: true, line: `${usd(low.s.paid)} of ${usd(low.s.sales)} in app sales`, finding: `${most.app} ${most.label} cost more here than at your other stores`, group: "Where the rest went", rows: costRows(low.s), todo: `Check the ${most.app} ${most.label} at ${low.store}, and turn off what you don't need` },
    });
  }
  return out;
}

const SAID: Record<Alert["kind"], string> = { "Low sales": "had low sales", "High ad spend": "spent more on ads", "Low payout": "had a low payout" };
function days(data: StorePayouts, week: { from: string; to: string }): Item[] {
  return alertsBetween(data, week.from, week.to).map((a): Item => {
    const show = (n: number) => (a.kind === "Low payout" ? `${Math.round(n * 100)}%` : usd(n));
    const lines = data.lines.filter((l) => l.date === a.date && l.store === a.store);
    const s = addUp(lines);
    const top = COSTS.filter((c) => s[c.key] < 0).sort((x, y) => s[x.key] - s[y.key])[0];
    // One app's sales, or the whole store's.
    const app = a.kind === "Low sales" ? PAYOUT_APPS.find((x) => a.text.startsWith(`${x} sales`)) : undefined;
    const note = a.usual > 0 ? `Usually ${show(a.usual)}` : "Not a usual charge";
    return {
      id: `${a.date}|${a.store}|${a.kind}|${a.text}`, title: app ? `${a.store} had low ${app} sales` : `${a.store} ${SAID[a.kind]}`, sub: dayName(a.date), amount: show(a.now), note,
      panel: {
        title: a.store, meta: dayName(a.date), label: a.kind === "Low sales" ? `${app ?? "App"} sales` : a.kind === "Low payout" ? "Paid to you" : "Ads and offer fees", big: show(a.now), bad: true,
        line: a.kind === "Low payout" ? `${usd(s.paid)} of ${usd(s.sales)} in app sales. ${note}.` : `${note}.`,
        finding: a.kind === "Low payout" && top ? `${top.label} took the most that day` : a.usual > 0 ? undefined : `${a.text.charAt(0).toUpperCase()}${a.text.slice(1)}`,
        ...(a.kind === "Low sales"
          ? { group: "Sales by app", rows: [...Map.groupBy(lines, (l) => l.app)].map(([app, ls]) => ({ label: <AppLabel app={app} />, value: usd(addUp(ls).sales) })) }
          : lines.length ? { group: "Where the rest went", rows: costRows(s) } : {}),
        todo: a.check,
      },
    };
  });
}

const small = (data: StorePayouts): Item[] =>
  smallChecks(data).filter((c) => !c.ok).map((c) => ({ id: c.title, title: c.title, sub: c.text, amount: c.amount, note: "To ask", panel: { title: c.title, meta: dayRange(data.from, data.to), label: "To ask", big: c.amount || "To check", finding: c.text } }));

/** `alerts`: the Alerts agent has run, so its days can show. */
export function HomeChecks({ data, week, alerts }: { data: StorePayouts; week: { from: string; to: string }; alerts: boolean }) {
  const lists: Record<Tab, Item[]> = { ask: toAsk(data, week), days: alerts ? days(data, week) : [], small: small(data) };
  const tabs = ([["ask", "Things to ask"], ["days", "Unusual days"], ["small", "Small amounts"]] as const).filter(([k]) => lists[k].length > 0).map(([key, label]) => ({ key, label, count: lists[key].length }));
  const [picked, setPicked] = useState<Tab>("ask");
  const [open, setOpen] = useState<string | null>(null);
  if (!tabs.length) return null;
  const tab = tabs.some((t) => t.key === picked) ? picked : tabs[0].key;
  const items = lists[tab];
  const at = items.findIndex((i) => i.id === open);
  const p = items[at]?.panel;
  const go = (n: number) => items[n] && (() => setOpen(items[n].id));
  return (
    <section aria-labelledby="check-h">
      <h2 id="check-h" className="text-[18px] leading-7 text-(--color-text-primary)">What to check</h2>
      <CountTabs<Tab> label="What to check" value={tab} onChange={(t) => { setPicked(t); setOpen(null); }} tabs={tabs} />
      <ul className="kf-surface mt-3 divide-y divide-(--color-border-default) overflow-hidden">
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)} className={cn("flex min-h-20 w-full items-center gap-5 px-5 py-3 text-left transition-colors hover:bg-(--color-neutral-lightest)", open === i.id && "bg-(--brand-200) hover:bg-(--brand-200)", inset)}>
              <span className="min-w-0 flex-1">
                <span className="block text-body-lg font-medium text-(--color-text-primary)">{i.title}</span>
                <span className="block truncate text-body-md text-(--color-text-secondary)">{i.sub}</span>
              </span>
              <span className="shrink-0 text-right">
                {i.amount && <span className="block text-[20px] leading-7 text-(--color-text-primary) tabular-nums">{i.amount}</span>}
                <span className={cn("block", quiet)}>{i.note}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-(--color-text-secondary)" />
            </button>
          </li>
        ))}
      </ul>
      {p && (
        <DetailDrawer open simple title={p.title} meta={p.meta} onClose={() => setOpen(null)} onPrev={go(at - 1)} onNext={go(at + 1)}>
          <PanelTop label={p.label} big={p.big} bad={p.bad} sub={p.line} finding={p.finding} />
          {p.group && !!p.rows?.length && (
            <PanelGroup title={p.group}>{p.rows.map((r, n) => (r.value ? <PanelRow key={n} label={r.label} value={r.value} /> : <p key={n} className="py-3 text-body-md text-(--color-text-primary)">{r.label}</p>))}</PanelGroup>
          )}
          {p.todo && (
            <section className="mt-6 border-t border-(--color-border-default) pt-4">
              <h3 className={quiet}>What to try</h3>
              <p className="mt-1 text-body-md text-(--color-text-primary)">{p.todo}.</p>
            </section>
          )}
        </DetailDrawer>
      )}
    </section>
  );
}

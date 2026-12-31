import { LAST, WEEKS } from "@/components/finance/PnlStory";
import { APPS, appLabel, chargebacks, type AppKey, type Chargeback } from "@/lib/finance/chargebacks";
import { shortStore, type Store } from "@/lib/finance/outlets";
import type { BoardSpec } from "@/lib/moncafe/boards";
import type { AgentId, ReportId } from "./agents";
import { accountStores, findOutlets, outletsLabel } from "./outletScope";
import { shiftRow, shiftedLabel } from "./timeShift";

// MVP 3: the dashboard an agent builds when it runs (Chargeback recovery → "Chargebacks").
// The owner shapes it in the chat ("only DoorDash", "add reasons", "last 4 weeks"), pins it to the
// sidebar, and can put it on a schedule. It covers the open restaurant's outlets, or the ones the owner names
// ("only Hyde Park", "without Wisconsin"); a schedule keeps that scope, so the email covers the same outlets. ("every Thursday at 8 AM, email me and update the dashboard").
// Figures come from the same chargebacks() as the /mvp2 Chargeback report, so they match it.
// Prototype: no model, a keyword parser reads the request.

export type WidgetId = "kpis" | "trend" | "apps" | "outlets" | "reasons" | "recent";

export const WIDGETS: { id: WidgetId; title: string; words: RegExp }[] = [
  { id: "kpis", title: "Totals", words: /\b(totals?|kpis?|headline|summary numbers)\b/ },
  { id: "trend", title: "Week by week", words: /(trend|week by week|weekly chart|over time|by week)/ },
  { id: "apps", title: "By delivery app", words: /(by app|per app|each app|app breakdown|by delivery app)/ },
  { id: "outlets", title: "Outlets with the most chargebacks", words: /\b(outlets?|stores?|locations?)\b/ },
  { id: "reasons", title: "Why orders get charged back", words: /\b(reasons?|why|causes?)\b/ },
  { id: "recent", title: "Latest chargebacks", words: /\b(recent|latest|list|table|transactions?)\b/ },
];
export const widgetTitle = (id: WidgetId) => WIDGETS.find((w) => w.id === id)!.title;

/** A card the owner pointed at ("Edit in chat"), attached to their next message. Either a block on an
 *  agent-built dashboard (`dash` + `widget`) or a section of a report (`report`, found by its title). */
export type CardRef = { title: string } & ({ dash: string; widget: WidgetId; report?: undefined } | { report: ReportId; dash?: undefined; widget?: undefined });

/** `stores`: the outlets the owner kept it to, empty = every outlet of the restaurant. */
export type DashConfig = { weeks: number; apps: AppKey[]; widgets: WidgetId[]; topN: number; stores: Store[] };
export type Automation = { schedule: string; email: boolean; dashboard: boolean; telegram?: boolean };
export type Dashboard = {
  id: string;
  title: string;
  /** The agent workflow that fills it. */
  workflow: string;
  agent: AgentId;
  config: DashConfig;
  pinned: boolean;
  automation?: Automation;
  updated: string;
  /** The chat it was built in, where it's customised. */
  thread?: string;
  /** A pinned /mvp2 report (P&L Summary, Payouts…) instead of the agent's own blocks. */
  report?: ReportId;
  /** Pinned by KoreFi for the owner (Masa Kitchen), not by the owner in a chat. */
  pinnedBy?: "team";
  /** Built on Taco Pros sample data for a restaurant with no reports yet. Labelled, and can't be pinned or scheduled. */
  sample?: boolean;
  /** Kept by a real flow (Mon' Cafe, components/moncafe): its latest summary, shown on top, and where the flow is edited. */
  live?: { note: string; at: string; href: string; data?: unknown };
  /** Mon' Cafe: made of parts (lib/moncafe/boards) instead of `config`. `preview`: a change Kori suggested, not kept yet. */
  board?: BoardSpec;
  preview?: BoardSpec;
};

export const DEFAULT_CONFIG: DashConfig = { weeks: 13, apps: [], widgets: ["kpis", "trend", "apps", "outlets"], topN: 5, stores: [] };

// ───────── Figures ─────────

const sum = (xs: Chargeback[], k: "amount" | "wonBack" = "amount") => xs.reduce((n, c) => n + c[k], 0);
const isOpen = (c: Chargeback) => c.status === "disputing" || c.status === "new";

/** The outlets a dashboard covers: the ones it's kept to, within the open restaurant (all of them by default). */
export function dashStores(cfg: DashConfig): readonly Store[] {
  const mine = accountStores();
  const kept = mine.filter((s) => cfg.stores.includes(s));
  return kept.length ? kept : mine;
}

export function dashData(cfg: DashConfig) {
  const from = Math.max(0, LAST - cfg.weeks + 1);
  const all = chargebacks(WEEKS, from, LAST, dashStores(cfg)).map(shiftRow);
  const rows = cfg.apps.length ? all.filter((c) => cfg.apps.includes(c.app)) : all;
  const won = rows.filter((c) => c.status === "won");
  const decided = rows.filter((c) => !isOpen(c));

  const group = <K extends string>(key: (c: Chargeback) => K) => {
    const m = new Map<K, Chargeback[]>();
    for (const c of rows) m.set(key(c), [...(m.get(key(c)) ?? []), c]);
    return [...m.entries()].map(([k, xs]) => ({ key: k, n: xs.length, amount: sum(xs), wonBack: sum(xs.filter((c) => c.status === "won"), "wonBack") })).sort((a, b) => b.amount - a.amount);
  };

  const weeks = [];
  for (let i = from; i <= LAST; i++) {
    const xs = rows.filter((c) => c.week === i);
    weeks.push({ label: shiftedLabel(i), charged: sum(xs), won: sum(xs.filter((c) => c.status === "won"), "wonBack") });
  }

  return {
    rows,
    kpis: { charged: sum(rows), won: sum(won, "wonBack"), open: sum(rows.filter(isOpen)), winRate: decided.length ? won.length / decided.length : null, n: rows.length },
    weeks,
    apps: (cfg.apps.length ? cfg.apps : APPS.map((a) => a.key)).map((k) => group((c) => c.app).find((g) => g.key === k) ?? { key: k, n: 0, amount: 0, wonBack: 0 }),
    outlets: group((c) => c.store).slice(0, cfg.topN),
    reasons: group((c) => c.reason),
    recent: [...rows].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
  };
}

export const appsLabel = (apps: AppKey[]) => (apps.length === 0 || apps.length === APPS.length ? "All apps" : apps.map(appLabel).join(" and "));
const keptTo = (cfg: DashConfig) => (cfg.stores.length ? outletsLabel(dashStores(cfg)) : null);
export const scopeLabel = (cfg: DashConfig) => [`Last ${cfg.weeks} weeks`, appsLabel(cfg.apps), keptTo(cfg) ?? "All outlets"].join(" · ");
/** For a sentence: "last 13 weeks, all apps, Hyde Park only". */
export const scopeSentence = (cfg: DashConfig) => [`last ${cfg.weeks} weeks`, appsLabel(cfg.apps).toLowerCase(), keptTo(cfg) ? `${keptTo(cfg)} only` : "all outlets"].join(", ");
export { shortStore };

// ───────── Reading a request ─────────

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "every thursday at 8 am" → "Every Thursday, 8:00 AM". Null when no day or cadence is named. */
export function parseSchedule(text: string): string | null {
  const s = text.toLowerCase();
  const day = DAYS.find((d) => new RegExp(`\\b${d}s?\\b|\\b${d.slice(0, 3)}\\b`).test(s));
  const daily = /\b(daily|every day|each day|every morning)\b/.test(s);
  const monthly = /\b(monthly|every month)\b/.test(s);
  if (!day && !daily && !monthly) return null;
  const t = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/);
  const h = t ? Number(t[1]) : 8;
  const time = `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${t?.[2] ?? "00"} ${t ? (t[3].startsWith("p") ? "PM" : "AM") : "AM"}`;
  if (daily) return `Daily, ${time}`;
  if (monthly) return `Monthly, 1st at ${time}`;
  return `Every ${cap(day!)}, ${time}`;
}

const APP_WORDS: [RegExp, AppKey][] = [
  [/door ?dash/, "doordash"],
  [/uber/, "uber"],
  [/grub ?hub/, "grubhub"],
];

export type Customised = { config: DashConfig; title?: string; pin?: boolean; automation?: Automation; changes: string[] };

/** What a chat message asks of the dashboard, or null when it isn't about the dashboard.
 *  `focus`: the card the owner pointed at, so "remove this" or "move it up" needs no card name. */
export function customize(text: string, d: Dashboard, focus?: WidgetId): Customised | null {
  const s = text.toLowerCase();
  const cfg: DashConfig = { ...d.config, apps: [...d.config.apps], widgets: [...d.config.widgets], stores: [...(d.config.stores ?? [])] };
  const changes: string[] = [];
  const out: Customised = { config: cfg, changes };

  const schedule = parseSchedule(s);
  if (schedule && /(every|each|daily|monthly|schedule|automat|send|email|report)/.test(s)) {
    let email = /e-?mail|mail|inbox/.test(s);
    let dashboard = /dashboard|update|refresh/.test(s);
    if (!email && !dashboard) email = dashboard = true;
    out.automation = { schedule, email, dashboard };
    if (dashboard) out.pin = true;
    changes.push(`${schedule}: ${[email && "email", dashboard && "dashboard"].filter(Boolean).join(" + ")}`);
  } else {
    if (/\bunpin\b/.test(s)) out.pin = false;
    else if (/\bpin\b|sidebar/.test(s)) out.pin = true;
    if (out.pin !== undefined) changes.push(out.pin ? "Pinned to your sidebar" : "Unpinned from your sidebar");

    const removing = /(remove|hide|drop|without|exclude|except|take out|no more|get rid)/.test(s);
    const named = APP_WORDS.filter(([re]) => re.test(s)).map(([, k]) => k);
    if (/\b(all|every) (the )?apps\b/.test(s)) {
      cfg.apps = [];
      changes.push("All apps");
    } else if (named.length) {
      cfg.apps = removing ? APPS.map((a) => a.key).filter((k) => !named.includes(k) && (d.config.apps.length === 0 || d.config.apps.includes(k))) : named;
      changes.push(cfg.apps.length ? `Only ${appsLabel(cfg.apps)}` : "All apps");
    }

    // Outlets: "only Hyde Park", "add Old Town", "without Wisconsin", "all outlets again".
    const places = findOutlets(text);
    const everyOutlet = /\b(all|every) (the |my )?(outlets?|stores?|locations?)\b/.test(s);
    const mine = accountStores();
    if (places.length) {
      const current = cfg.stores.length ? cfg.stores : [...mine];
      const adding = /\b(add|also|include|plus)\b/.test(s) && cfg.stores.length > 0;
      const next = removing ? current.filter((x) => !places.includes(x)) : adding ? [...new Set([...cfg.stores, ...places])] : places;
      if (next.length) {
        cfg.stores = next.length === mine.length ? [] : next;
        changes.push(cfg.stores.length ? `Only ${outletsLabel(cfg.stores)}` : "All outlets");
      }
    } else if (everyOutlet && cfg.stores.length) {
      cfg.stores = [];
      changes.push("All outlets");
    }

    const w = s.match(/\b(\d{1,2})\s*weeks?\b/);
    const weeks = w ? Number(w[1]) : /last month|past month|4 weeks/.test(s) ? 4 : /quarter|3 months|13 weeks/.test(s) ? 13 : null;
    if (weeks) {
      cfg.weeks = Math.min(13, Math.max(1, weeks));
      changes.push(`Last ${cfg.weeks} weeks`);
    }

    const top = s.match(/\btop (\d{1,2})\b/);
    if (top) {
      cfg.topN = Math.min(15, Math.max(1, Number(top[1])));
      if (!cfg.widgets.includes("outlets")) cfg.widgets.push("outlets");
      changes.push(`Top ${cfg.topN} outlets`);
    }

    for (const wd of WIDGETS) {
      if (!wd.words.test(s)) continue;
      if (wd.id === "outlets" && (top || places.length || everyOutlet)) continue;
      const has = cfg.widgets.includes(wd.id);
      if (removing && has) {
        cfg.widgets = cfg.widgets.filter((x) => x !== wd.id);
        changes.push(`Removed ${wd.title.toLowerCase()}`);
      } else if (!removing && !has) {
        cfg.widgets.push(wd.id);
        changes.push(`Added ${wd.title.toLowerCase()}`);
      }
    }

    // The pointed-at card: "remove this", "move it to the top", "show 10" (outlets) act on it.
    if (focus && cfg.widgets.includes(focus)) {
      const t = widgetTitle(focus).toLowerCase();
      const named = WIDGETS.some((wd) => wd.words.test(s));
      if (removing && !named) {
        cfg.widgets = cfg.widgets.filter((x) => x !== focus);
        changes.push(`Removed ${t}`);
      } else if (/(move|put|bring).*(up|top|first)|to the top/.test(s)) {
        cfg.widgets = [focus, ...cfg.widgets.filter((x) => x !== focus)];
        changes.push(`Moved ${t} to the top`);
      } else if (/(move|put).*(down|bottom|last|end)/.test(s)) {
        cfg.widgets = [...cfg.widgets.filter((x) => x !== focus), focus];
        changes.push(`Moved ${t} to the bottom`);
      } else if (focus === "outlets" && !top) {
        const n = s.match(/\b(\d{1,2})\b/);
        if (n && !w) {
          cfg.topN = Math.min(15, Math.max(1, Number(n[1])));
          changes.push(`Top ${cfg.topN} outlets`);
        }
      }
    }

    const name = text.match(/(?:rename(?: it)?|call it|title it)(?: to)?\s+["“']?([^"”']+)["”']?/i);
    if (name) {
      out.title = name[1].trim().replace(/[.!]$/, "");
      changes.push(`Renamed to ${out.title}`);
    }
  }

  return changes.length ? out : null;
}

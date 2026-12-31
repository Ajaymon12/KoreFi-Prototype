"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, FileText, LayoutDashboard, LayoutGrid, List, Pin as Pin2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shell/PageHeader";
import { agentOf } from "@/lib/mvp3/agents";
import { hasHome, OWN_DASHES } from "@/lib/mvp3/accounts";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { TEMPLATES, TEMPLATE_IDS, boardScope, isBuiltBoard } from "@/lib/moncafe/boards";
import { useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { Art, artFor } from "@/components/moncafe/AgentsHome";
import { useAgents } from "./AgentsProvider";
import { useAccount } from "./AccountSwitcher";
import { AgentAvatar } from "./AgentAvatar";
import { PinToggle, SampleTag, shortSchedule } from "./AgentDashboard";
import { useOpenPinned } from "./Mvp3Sidebar";
import { card } from "./pageParts";
import { SortLabel, bodyRow, cellPad, headRow, type Sort } from "./tableParts";
import { focusRing } from "@/components/mvp3/styles";

// /dashboards: every dashboard the agents keep, as cards or a list. Running an agent no longer pins its dashboard;
// the owner pins the ones they want in the sidebar from here (or from the dashboard itself).


type View = "cards" | "list";
const VIEW_KEY = "kf-mvp3-dashboards-view";
const FILTERS = [
  { id: "all", label: "All", match: () => true },
  { id: "pinned", label: "Pinned", match: (d: Dashboard) => d.pinned },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];

/** The latest run's summary, first line, without the leading emoji the flows write for Telegram. */
const note = (d: Dashboard) =>
  d.live?.note
    ?.split("\n")
    .map((l) => l.replace(/^[\p{Extended_Pictographic}\u2796\uFE0F\s•\-–—]+/u, "").trim())
    .find(Boolean);
const ownDash = (d: Dashboard) => OWN_DASHES.find((x) => x.id === d.id);
/** A customer's dashboard shows the agent that made it, drawn as on the Agents page. */
const DashArt = ({ d, size }: { d: Dashboard; size: number }) => {
  const own = ownDash(d);
  return own ? <span className="flex"><Art name={artFor(own.workflow)} size={size} /></span> : <AgentAvatar agent={d.agent} size={size} />;
};
/** For the list view: the note, or what the dashboard will show once it runs. */
const about = (d: Dashboard) => ownDash(d)?.about ?? (d.board && isBuiltBoard(d.id) ? `${TEMPLATES[d.board.template].about}. ${boardScope(d.board)}` : undefined) ?? note(d) ?? "Fills in after the agent's first run";

/** Open a dashboard: in its chat for accounts with a Home (like the sidebar does), else full page. */
function useOpen() {
  const openPinned = useOpenPinned();
  const home = hasHome(useAccount().account);
  return (id: string) => (e: React.MouseEvent) => {
    if (home && openPinned(id)) e.preventDefault();
  };
}

function Pin({ d }: { d: Dashboard }) {
  const { pinDashboard, pinReport } = useAgents();
  if (d.sample) return <SampleTag />;
  return <PinToggle on={d.pinned} onToggle={() => (d.report ? pinReport(d.report, !d.pinned) : pinDashboard(d.id, !d.pinned))} />;
}

/** The card's own pin: a quiet icon until hovered, filled orange once pinned. */
function CardPin({ d }: { d: Dashboard }) {
  const { pinDashboard, pinReport } = useAgents();
  if (d.sample) return <SampleTag />;
  const toggle = () => (d.report ? pinReport(d.report, !d.pinned) : pinDashboard(d.id, !d.pinned));
  return (
    <button
      type="button"
      aria-pressed={d.pinned}
      aria-label={d.pinned ? `Unpin ${d.title} from sidebar` : `Pin ${d.title} to sidebar`}
      title={d.pinned ? "Pinned to the sidebar. Click to unpin" : "Pin to sidebar"}
      onClick={toggle}
      className={cn(
        "grid size-8 place-items-center rounded-medium transition-[color,background-color,opacity] [&_svg]:size-4",
        focusRing,
        d.pinned
          ? "bg-(--color-primary)/12 text-(--color-primary) hover:bg-(--color-primary)/20"
          : "bg-(--color-background-secondary)/90 text-(--color-text-secondary) opacity-0 shadow-[0_0_0_1px_var(--color-border-default)] group-hover:opacity-100 hover:text-(--color-text-primary) focus-visible:opacity-100",
      )}
    >
      <Pin2 aria-hidden className={cn(d.pinned && "fill-current")} />
    </button>
  );
}

function When({ d }: { d: Dashboard }) {
  return d.automation ? (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <CalendarClock aria-hidden className="size-3.5 shrink-0" />
      {shortSchedule(d.automation.schedule)}
    </span>
  ) : (
    <span className="whitespace-nowrap">Not scheduled</span>
  );
}

// ── Card previews: a schematic of what each dashboard looks like, so the grid can be scanned by shape. Decorative
// (aria-hidden) and figure-free on purpose: the numbers live on the dashboard. ──

const ink = "bg-(--color-text-tertiary)/25";
const accent = "bg-(--color-primary)/70";

function Bars({ hs, hot }: { hs: number[]; hot?: number }) {
  return (
    <div className="flex h-full items-end gap-1.5">
      {hs.map((h, i) => (
        <span key={i} className={cn("w-full rounded-t-[3px]", i === hot ? accent : ink)} style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

function Tiles() {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex flex-col gap-1 rounded-[4px] bg-(--color-background-secondary) p-1.5">
          <span className={cn("h-1 w-2/3 rounded-full", ink)} />
          <span className={cn("h-1.5 w-1/2 rounded-full", i === 0 ? accent : "bg-(--color-text-tertiary)/45")} />
        </span>
      ))}
    </div>
  );
}

function Rows({ n = 4, flag }: { n?: number; flag?: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="flex items-center gap-2 rounded-[4px] bg-(--color-background-secondary) px-2 py-1.5">
          <span className={cn("size-1.5 shrink-0 rounded-full", i === flag ? accent : ink)} />
          <span className={cn("h-1 rounded-full", ink)} style={{ width: `${46 - ((i * 13) % 20)}%` }} />
          <span className={cn("ml-auto h-1 w-6 rounded-full", ink)} />
        </span>
      ))}
    </div>
  );
}

function Line() {
  return (
    <svg viewBox="0 0 200 60" preserveAspectRatio="none" className="h-full w-full overflow-visible">
      <path d="M0 44 L28 38 L56 41 L84 30 L112 33 L140 22" fill="none" strokeWidth="2" className="stroke-(--color-text-tertiary)/45" vectorEffect="non-scaling-stroke" />
      <path d="M140 22 L170 14 L200 18" fill="none" strokeWidth="2" strokeDasharray="4 4" className="stroke-(--color-primary)" vectorEffect="non-scaling-stroke" />
      <circle cx="140" cy="22" r="3" className="fill-(--color-primary)" />
    </svg>
  );
}

function Week() {
  const on = [
    [1, 1, 0, 1, 1, 1, 0],
    [0, 1, 1, 0, 1, 1, 1],
    [1, 0, 1, 1, 0, 1, 1],
  ];
  return (
    <div className="grid grid-cols-7 gap-1">
      {on.flat().map((x, i) => (
        <span key={i} className={cn("h-3.5 rounded-[3px]", i === 9 ? accent : x ? ink : "bg-(--color-background-secondary)")} />
      ))}
    </div>
  );
}

function Preview({ d }: { d: Dashboard }) {
  const body = (() => {
    switch (d.workflow) {
      case "payout-check":
      case "board":
        return (
          <div className="flex h-full flex-col gap-2">
            <Tiles />
            {d.board?.blocks.includes("weeks") ? <div className="min-h-0 flex-1"><Bars hs={[60, 72, 55, 80, 66, 88, 74]} hot={5} /></div> : <Rows n={2} flag={0} />}
          </div>
        );
      case "channel-pnl":
        return (
          <div className="flex h-full flex-col gap-2">
            <Tiles />
            <div className="min-h-0 flex-1">
              <Bars hs={[55, 70, 48, 82, 64, 90, 74]} hot={5} />
            </div>
          </div>
        );
      case "labor-leakage":
        return <Bars hs={[40, 52, 95, 46, 58, 44, 50, 38]} hot={2} />;
      case "labor-forecast":
        return <Line />;
      case "schedule":
        return <Week />;
      case "payroll":
        return <Rows n={3} flag={1} />;
      case "payouts":
        return (
          <div className="flex h-full flex-col gap-2">
            <Tiles />
            <Rows n={1} />
          </div>
        );
      default:
        return d.report ? <Rows n={3} /> : <Rows n={3} flag={0} />;
    }
  })();
  return (
    <div aria-hidden className="h-[104px] overflow-hidden rounded-t-[inherit] border-b border-(--color-border-default) bg-(--color-neutral-lightest) px-5 pt-5 pb-4">
      {body}
    </div>
  );
}

function DashCard({ d }: { d: Dashboard }) {
  const onOpen = useOpen();
  const agent = agentOf(d.agent);
  const latest = ownDash(d) || (d.board && isBuiltBoard(d.id)) ? about(d) : note(d);
  return (
    <li className={cn(card, "group relative flex flex-col transition-shadow hover:shadow-[0_4px_16px_-6px_rgb(0_0_0/0.12)]")}>
      <Preview d={d} />
      <div className="absolute top-2.5 right-2.5 z-10">
        <CardPin d={d} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        {/* The title's link covers the card (after:inset-0), so the pin stays its own button. */}
        <Link href={`/dashboard?id=${d.id}`} onClick={onOpen(d.id)} className={cn("truncate text-subtitle-sm font-medium text-(--color-text-primary) after:absolute after:inset-0 after:rounded-large after:content-['']", focusRing)}>
          {d.title}
        </Link>
        <p className={cn("line-clamp-2 min-h-[2lh] text-body-sm", latest ? "text-(--color-text-secondary)" : "text-(--color-text-tertiary)")}>{latest ?? about(d)}</p>
        <div className="mt-auto flex items-center gap-2 pt-2 text-body-sm text-(--color-text-secondary)">
          <span title={agent.name} className="shrink-0">
            <DashArt d={d} size={20} />
            <span className="sr-only">{agent.name}</span>
          </span>
          <When d={d} />
          <span className="ml-auto min-w-0 truncate text-(--color-text-tertiary) tabular-nums">{d.updated}</span>
        </div>
      </div>
    </li>
  );
}

// ── The list: a data grid without row numbers, selection or totals (docs/data-grid-pattern.md). Phones keep Name and Pin. ──

const COLS = "grid grid-cols-[minmax(0,1fr)_var(--pin)] md:grid-cols-[184px_minmax(0,1fr)_var(--pin)] lg:grid-cols-[184px_minmax(0,1fr)_minmax(0,184px)_136px_140px_var(--pin)]";
type SortKey = "name" | "agent" | "schedule" | "updated";
const CELL = cn(cellPad, "flex h-full min-w-0 items-center");
const WIDE = "hidden lg:flex";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** When it last updated, for sorting. Sample dashboards only carry a label ("Thu 8:00 AM", "Daily 7:00 AM", "2:15 PM"): its latest past occurrence. */
function updatedAt(d: Dashboard, now: Date) {
  if (d.live) return Date.parse(d.live.at) || 0;
  const m = d.updated.match(/(\d{1,2}):(\d{2}) ([AP]M)/);
  if (!m) return 0;
  const at = new Date(now);
  at.setHours((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0), Number(m[2]), 0, 0);
  const day = DAYS.indexOf(d.updated.slice(0, 3));
  if (day >= 0) at.setDate(at.getDate() - ((at.getDay() - day + 7) % 7));
  if (at > now) at.setDate(at.getDate() - (day >= 0 ? 7 : 1));
  return at.getTime();
}

function sorted(list: Dashboard[], sort: Sort<SortKey> | null) {
  if (!sort) return list;
  const now = new Date();
  const text = (d: Dashboard) => (sort.key === "name" ? d.title : sort.key === "agent" ? agentOf(d.agent).name : d.automation ? shortSchedule(d.automation.schedule) : "");
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    if (sort.key === "updated") return dir * (updatedAt(a, now) - updatedAt(b, now));
    // Not scheduled stays last either way.
    if (sort.key === "schedule" && !a.automation !== !b.automation) return a.automation ? -1 : 1;
    return dir * text(a).localeCompare(text(b));
  });
}

function DashRow({ d }: { d: Dashboard }) {
  const onOpen = useOpen();
  const text = about(d);
  return (
    <div role="row" className={cn(COLS, bodyRow, "relative items-center text-body-md text-(--color-text-secondary) transition-colors hover:bg-(--color-neutral-lightest)")}>
      <div role="cell" className={cn(CELL, "gap-2")}>
        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-(--gray-300) [&_svg]:size-3.5">{d.report ? <FileText /> : <LayoutDashboard />}</span>
        <Link href={`/dashboard?id=${d.id}`} onClick={onOpen(d.id)} title={d.title} className={cn("truncate font-medium text-(--color-text-primary) after:absolute after:inset-0 after:content-['']", focusRing)}>
          {d.title}
        </Link>
      </div>
      {/* Above the row's link, so its full text shows on hover; a click still opens the dashboard. */}
      <div role="cell" className={cn(CELL, "hidden md:flex")}>
        <Link href={`/dashboard?id=${d.id}`} onClick={onOpen(d.id)} tabIndex={-1} aria-hidden title={text} className="relative z-10 truncate">
          {text}
        </Link>
        <span className="sr-only">{text}</span>
      </div>
      <div role="cell" className={cn(CELL, WIDE, "gap-2")}>
        <DashArt d={d} size={24} />
        <span className="truncate">{agentOf(d.agent).name}</span>
      </div>
      <div role="cell" className={cn(CELL, WIDE)}>
        <When d={d} />
      </div>
      <div role="cell" className={cn(CELL, WIDE, "tabular-nums")}>
        <span className="truncate">{d.updated}</span>
      </div>
      <div role="cell" className="relative z-10 flex h-full items-center justify-center px-3">
        <Pin d={d} />
      </div>
    </div>
  );
}

function DashTable({ list }: { list: Dashboard[] }) {
  const [sort, setSort] = useState<Sort<SortKey> | null>(null);
  // Ascending, then descending, then back to the page's own order. Updated starts at the newest.
  const onSort = (key: SortKey) =>
    setSort((s) => {
      const first = key === "updated" ? "desc" : "asc";
      if (s?.key !== key) return { key, dir: first };
      return s.dir === first ? { key, dir: first === "asc" ? "desc" : "asc" } : null;
    });
  const head = (key: SortKey, label: string, className?: string) => (
    <div role="columnheader" aria-sort={sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("h-full min-w-0 border-r border-(--color-border-default)", className)}>
      <SortLabel k={key} label={label} sort={sort} onSort={onSort} />
    </div>
  );
  return (
    // The last column holds the pin, or the wider "Sample data" tag.
    <div role="table" aria-label="Dashboards" style={{ "--pin": list.some((d) => d.sample) ? "132px" : "56px" } as React.CSSProperties} className={cn(card, "overflow-hidden")}>
      <div role="row" className={cn(COLS, headRow, "items-center")}>
        {head("name", "Name")}
        <div role="columnheader" className={cn(CELL, "hidden md:flex")}>Latest</div>
        {head("agent", "Agent", "hidden lg:block")}
        {head("schedule", "Schedule", "hidden lg:block")}
        {head("updated", "Updated", "hidden lg:block")}
        <div role="columnheader" className="px-3 text-center">Pin</div>
      </div>
      {sorted(list, sort).map((d) => (
        <DashRow key={d.id} d={d} />
      ))}
    </div>
  );
}

/** Mon' Cafe: a new dashboard starts in the chat, from a template or in the owner's own words. */
function StartNew() {
  const { ask, newChat } = useAgents();
  const router = useRouter();
  const go = (start: () => void) => {
    start();
    router.push("/");
  };
  const tile = cn("kf-surface flex h-full w-full flex-col gap-1 p-4 text-left transition-shadow hover:shadow-[0_4px_16px_-6px_rgb(0_0_0/0.12)]", focusRing);
  return (
    <section aria-label="Build a dashboard" className="space-y-2.5">
      <h2 className="text-subtitle-lg font-normal text-(--color-text-primary)">Build a dashboard with Kori</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {TEMPLATE_IDS.map((t) => (
          <li key={t}>
            <button type="button" onClick={() => go(() => ask(TEMPLATES[t].ask))} className={tile}>
              <span className="text-body-md font-medium text-(--color-text-primary)">{TEMPLATES[t].title}</span>
              <span className="text-body-sm text-(--color-text-secondary)">{TEMPLATES[t].about}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => go(newChat)} className={tile}>
            <span className="text-body-md font-medium text-(--color-text-clickable)">Describe your own</span>
            <span className="text-body-sm text-(--color-text-secondary)">Tell Kori what you want to see</span>
          </button>
        </li>
      </ul>
    </section>
  );
}

/** People who can only look can't save a dashboard, so they aren't offered one. */
function CanBuild() {
  const me = useMe();
  return me && allows(me, "editor") ? <StartNew /> : null;
}

function ViewToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const opts = [
    { id: "cards" as const, label: "Cards", Icon: LayoutGrid },
    { id: "list" as const, label: "List", Icon: List },
  ];
  return (
    <div role="group" aria-label="View" className="inline-flex h-9 shrink-0 items-center rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) p-0.5">
      {opts.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={view === id}
          aria-label={label}
          title={label}
          onClick={() => onChange(id)}
          className={cn("grid h-full w-8 place-items-center rounded-small transition-colors [&_svg]:size-4", focusRing, view === id ? "bg-(--color-neutral-light) text-(--color-text-primary)" : "text-(--color-text-secondary) hover:text-(--color-text-primary)")}
        >
          <Icon aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function DashboardsPage() {
  const { dashboards } = useAgents();
  const { account } = useAccount();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");
  const [view, setViewState] = useState<View>("cards");
  // The view is remembered per browser; read after mount (no localStorage on the server).
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "list") setViewState("list");
    } catch {}
  }, []);
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

  const needle = q.trim().toLowerCase();
  const match = FILTERS.find((f) => f.id === filter)!.match;
  const shown = dashboards.filter((d) => match(d) && (!needle || `${d.title} ${agentOf(d.agent).name}`.toLowerCase().includes(needle)));

  return (
    <>
      <PageHeader title="Dashboards" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1100px] space-y-6 px-4 py-6 sm:px-6">
          {account.id === "moncafe" && <CanBuild />}
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-0 flex-1 basis-64">
              <span className="sr-only">Search dashboards</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--color-text-secondary)" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search dashboards"
                className="h-9 w-full rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) pr-3 pl-9 text-body-md text-(--color-text-primary) outline-none placeholder:text-(--color-text-secondary) focus:border-(--color-focus-primary)"
              />
            </label>
            <div role="tablist" aria-label="Show" className="flex gap-2">
              {FILTERS.map((f) => {
                const n = dashboards.filter(f.match).length;
                const on = filter === f.id;
                return (
                  <button
                    key={f.id}
                    role="tab"
                    type="button"
                    aria-selected={on}
                    onClick={() => setFilter(f.id)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-circle border px-3.5 text-body-md font-medium transition-colors",
                      focusRing,
                      "focus-visible:outline-offset-2",
                      on ? "border-transparent bg-(--color-text-primary) text-(--color-text-inverse-primary)" : "border-(--color-border-default) bg-(--color-background-secondary) text-(--color-text-primary) hover:bg-(--color-neutral-lightest)",
                    )}
                  >
                    {f.label}
                    <span className={cn("min-w-5 rounded-circle px-1.5 text-center text-body-sm tabular-nums", on ? "bg-white/20" : "bg-(--color-neutral-light) text-(--color-text-secondary)")}>{n}</span>
                  </button>
                );
              })}
            </div>
            <ViewToggle view={view} onChange={setView} />
          </div>

          {!shown.length ? (
            <p className="py-16 text-center text-body-md text-(--color-text-secondary)">
              {needle ? (
                `No dashboards match “${q.trim()}”`
              ) : filter === "pinned" ? (
                "Nothing pinned yet. Pin a dashboard to keep it in your sidebar."
              ) : (
                <>
                  No dashboards yet. Run an agent to build one, from{" "}
                  <Link href="/agents" className="text-(--color-text-clickable) hover:underline">
                    Agents
                  </Link>
                  .
                </>
              )}
            </p>
          ) : view === "cards" ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((d) => (
                <DashCard key={d.id} d={d} />
              ))}
            </ul>
          ) : (
            <DashTable list={shown} />
          )}
        </div>
      </div>
    </>
  );
}

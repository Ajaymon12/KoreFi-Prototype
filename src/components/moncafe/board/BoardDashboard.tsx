"use client";
// A Mon' Cafe dashboard made of parts (lib/moncafe/boards): Payout check, and the ones Kori builds from a template. The
// board says which parts and what they cover; the filters on top only change what this person is looking at. A change
// Kori suggests shows as a preview until someone keeps it.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Store, Trash2, TriangleAlert } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Skeleton } from "@/components/shadcn/skeleton";
import { PageHeader } from "@/components/shell/PageHeader";
import { PinButton, ScheduleControl, barBtn } from "@/components/mvp3/AgentDashboard";
import { useAgents } from "@/components/mvp3/AgentsProvider";
import { MultiSelectChip } from "@/components/ui/MultiSelectChip";
import { WeekPicker, type Weeks } from "@/components/ui/WeekPicker";
import { BOARD_APPS, BOARD_OUTLETS, BOARD_WEEKS, isBuiltBoard, type BlockId, type BoardSpec } from "@/lib/moncafe/boards";
import { mc, useMc } from "@/lib/moncafe/client";
import { DAY, DEFAULT_TZ, isoDay, zoned } from "@/lib/moncafe/time";
import type { PayoutWeeks } from "@/lib/moncafe/server/payouts";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";
import { AppLogo, ByApp, ByStore, ByWeek, Figures, OrdersToCheck, Paid, Uploads, noticeOf } from "./blocks";

const GAP = /[?&]gap=([a-z-]+)/;
const BLOCK: Record<BlockId, (p: { r: PayoutWeeks; spec: BoardSpec }) => React.ReactNode> = {
  paid: ({ r }) => <Paid r={r} />,
  figures: ({ r, spec }) => <Figures r={r} template={spec.template} />,
  orders: ({ r }) => <OrdersToCheck r={r} />,
  apps: ({ r }) => <ByApp r={r} />,
  stores: ({ r }) => <ByStore r={r} />,
  weeks: ({ r }) => <ByWeek r={r} />,
};
const text = "rounded-small px-1 text-body-md outline-none hover:underline focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)";

/** Only boards Kori built can go; Payout check belongs to its agent. */
function More({ d }: { d: Dashboard }) {
  const { deleteBoard } = useAgents();
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label="Dashboard options" className={cn(barBtn, "w-8 justify-center")}>
          <MoreHorizontal className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setAsk(true)}>
            <Trash2 aria-hidden /> Delete dashboard
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {d.title}?</AlertDialogTitle>
            <AlertDialogDescription>It goes for everyone in the restaurant and can&apos;t be brought back. Your reports stay.</AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                deleteBoard(d.id).then(
                  () => router.push("/dashboards"),
                  (x: unknown) => setError(`Couldn't delete it. ${x instanceof Error ? x.message : ""}`),
                );
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function BoardDashboard({ d, actions }: { d: Dashboard & { board: BoardSpec }; actions?: React.ReactNode }) {
  const { keepBoard, undoPreview } = useAgents();
  const spec = d.preview ?? d.board;
  const [today] = useState(() => {
    const z = zoned(new Date(), DEFAULT_TZ);
    return Date.UTC(z.year, z.month - 1, z.day);
  });
  const lastWeek = today - (((new Date(today).getUTCDay() + 6) % 7) + 7) * DAY;
  const start = (s: BoardSpec) => ({ weeks: { from: isoDay(lastWeek - (s.weeks - 1) * 7 * DAY), to: isoDay(lastWeek) } as Weeks, apps: s.apps, outlets: s.outlets });
  const [view, setView] = useState(() => start(spec));
  // The board changed (Kori, or a kept change): look at it as it is now.
  const now = JSON.stringify(spec);
  const [seen, setSeen] = useState(now);
  if (seen !== now) {
    setSeen(now);
    setView(start(spec));
  }
  const { weeks, apps, outlets } = view;
  const looking = JSON.stringify(view) !== JSON.stringify(start(spec));
  // ?gap=doordash, grubhub-days, apps or pos shows a week with that missing (server/payouts → GAPS).
  const [gap] = useState(() => (typeof window === "undefined" ? undefined : GAP.exec(window.location.search)?.[1]));
  const query = new URLSearchParams([["from", weeks.from], ["to", weeks.to], ...apps.map((a) => ["app", a]), ...outlets.map((o) => ["outlet", o]), ...(gap ? [["gap", gap]] : [])]).toString();
  const { data, error, reload } = useMc(() => mc.payoutWeeks(query).then((r) => ({ r, query })), query);
  const r = data?.r;
  // While other weeks load, the last ones stay, dimmed.
  const old = !!data && data.query !== query;
  const notice = r && noticeOf(r);

  // What the preview changes, outlined: everything when it covers other apps, outlets or weeks, else the parts it adds.
  const covers = (s: BoardSpec) => JSON.stringify([s.weeks, s.apps, s.outlets]);
  const all = !!d.preview && covers(d.preview) !== covers(d.board);
  const hot = (b: BlockId) => !!d.preview && ((all && b === "figures") || !d.board.blocks.includes(b));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState("");

  return (
    <>
      <PageHeader
        title={spec.title}
        crumb={{ label: "Dashboards", href: "/dashboards" }}
        actions={
          <div className="flex items-center gap-1.5">
            {d.live && <ScheduleControl d={d} />}
            <PinButton d={d} />
            {isBuiltBoard(d.id) && <More d={d} />}
            {actions}
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 px-4 pt-4 pb-6 sm:px-6">
          {d.preview && (
            <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-medium border border-(--brand-500) bg-(--brand-300) px-3 py-2 text-body-md text-(--color-text-primary)">
              <span className="font-medium">Preview</span>
              <span className="min-w-0 flex-1">{failed || "This dashboard hasn't changed yet."}</span>
              <button
                type="button"
                disabled={saving}
                className={cn(text, "font-medium")}
                onClick={() => {
                  setSaving(true);
                  setFailed("");
                  keepBoard(d.id)
                    .catch((x: unknown) => setFailed(`Couldn't save it. ${x instanceof Error ? x.message : ""}`))
                    .finally(() => setSaving(false));
                }}
              >
                Keep
              </button>
              <button type="button" className={text} onClick={() => undoPreview(d.id)}>Undo</button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <WeekPicker value={weeks} onChange={(w) => setView({ ...view, weeks: w })} today={isoDay(today)} back={26} most={BOARD_WEEKS} />
            <MultiSelectChip label="Outlets" noun="outlets" icon={Store} options={BOARD_OUTLETS.map((o) => ({ value: o, label: o }))} value={outlets} onChange={(v) => setView({ ...view, outlets: v })} />
            <MultiSelectChip label="Apps" noun="apps" options={BOARD_APPS.map((a) => ({ value: a, label: a, mark: <AppLogo app={a} /> }))} value={apps} onChange={(v) => setView({ ...view, apps: v })} />
            {looking && (
              <button type="button" onClick={() => setView(start(spec))} className="h-8 rounded-medium px-2 text-body-md text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
                Reset
              </button>
            )}
          </div>

          {error && (!r || old) ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 py-6 text-body-md text-(--color-text-secondary)">
              Couldn&apos;t load these weeks. {error.message}
              <button type="button" onClick={reload} className="text-(--color-text-clickable) hover:underline">Try again</button>
            </div>
          ) : !r ? (
            <div aria-busy="true" aria-label="Loading" className="space-y-4">
              <Skeleton className="h-24 w-72" />
              <Skeleton className="h-28 w-full rounded-large" />
              <Skeleton className="h-44 w-full rounded-large" />
            </div>
          ) : (
            <div aria-busy={old} className={cn("flex flex-col gap-6 transition-opacity duration-200", old && "opacity-50")}>
              {notice && (
                <div role="status" className="flex gap-2.5 rounded-medium border border-(--amber-500) bg-(--amber-200) px-3 py-2.5">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-(--amber-1100)" />
                  <div>
                    <p className="text-body-md font-medium text-(--color-text-primary)">{notice.title}</p>
                    <p className="text-body-sm text-(--color-text-secondary)">{notice.text}</p>
                  </div>
                </div>
              )}
              {spec.blocks.map((b) => {
                const Block = BLOCK[b];
                return (
                  <div key={b} className={cn(hot(b) && "rounded-large outline-2 outline-offset-2 outline-(--color-primary)")}>
                    <Block r={r} spec={spec} />
                  </div>
                );
              })}
              <Uploads r={r} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAgents } from "./AgentsProvider";
import { AgentDashboard, PinToggle, ScheduleControl } from "./AgentDashboard";
import { ReportView } from "./reportViews";
import type { CardRef } from "@/lib/mvp3/dashboards";
import { PointLayer } from "./PointLayer";
import { DailyPnlDashboard } from "@/components/moncafe/DailyPnlDashboard";
import { ScheduleDashboard } from "@/components/moncafe/ScheduleDashboard";
import { LaborForecastDashboard, LaborLeakageDashboard, PayrollCheckDashboard } from "@/components/moncafe/LaborDashboards";
import { InventoryDashboard } from "@/components/moncafe/InventoryDashboard";
import { BoardDashboard } from "@/components/moncafe/board/BoardDashboard";
import { Skeleton } from "@/components/shadcn/skeleton";
import { OWN_DASHES } from "@/lib/mvp3/accounts";
import { CustomerDashboard } from "@/components/workflows/CustomerDashboard";
import { isBuiltBoard } from "@/lib/moncafe/boards";

// A pinned dashboard, full page. Kori opens beside it, on the chat it was built in or last talked about in.
export function DashboardPage() {
  const id = useSearchParams().get("id");
  const { dashboards, boardsReady, canvasView, openKori, pinReport, setPointed } = useAgents();
  const d = dashboards.find((x) => x.id === id);
  if (!d && !boardsReady && (isBuiltBoard(id ?? "") || OWN_DASHES.some((x) => x.id === id))) return <div aria-busy="true" aria-label="Loading" className="flex-1 p-6"><Skeleton className="h-28 w-full rounded-large" /></div>;
  if (!d)
    return (
      <div className="grid flex-1 place-items-center p-6 text-center text-body-md text-(--color-text-secondary)">
        <p>
          This dashboard isn’t here any more. Run an agent to build one, from{" "}
          <Link href="/agents" className="text-(--color-text-clickable) hover:underline">
            Agents
          </Link>
          .
        </p>
      </div>
    );
  if (OWN_DASHES.some((x) => x.id === d.id)) return <CustomerDashboard key={d.id} id={d.id} />;
  // Mon' Cafe's Daily P&L flow: the latest run's own figures.
  if (d.id === "dash-pnl") return <DailyPnlDashboard d={d} />;
  if (d.id === "dash-leakage") return <LaborLeakageDashboard d={d} />;
  if (d.id === "dash-forecast") return <LaborForecastDashboard d={d} />;
  if (d.id === "dash-payroll") return <PayrollCheckDashboard d={d} />;
  if (d.id === "dash-inventory") return <InventoryDashboard d={d} />;
  if (d.board) return <BoardDashboard key={d.id} d={{ ...d, board: d.board }} />;
  // Kori opens beside it from the top bar; an answer can move it to another week or outlet.
  if (d.id === "dash-schedule") return <ScheduleDashboard d={d} view={canvasView} />;
  // Pointing at a card opens Kori beside the page, with the card in the message box.
  const point = (r: CardRef) => {
    openKori(`dashboard:${d.id}`);
    setPointed(r);
  };
  // A pinned report (P&L Summary…): the real report full page, with its schedule and Unpin on top.
  if (d.report) {
    const report = d.report;
    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="absolute top-1.5 right-3 z-10 flex items-center gap-1.5 bg-(--color-background-secondary)">
          <ScheduleControl d={d} />
          <PinToggle on onToggle={() => pinReport(report, false)} />
        </div>
        <PointLayer report={report} className="flex min-h-0 flex-1 flex-col [&>div:first-child]:pr-[300px]" onPoint={point}>
          <ReportView report={report} />
        </PointLayer>
      </div>
    );
  }
  return <AgentDashboard d={d} onPoint={point} />;
}

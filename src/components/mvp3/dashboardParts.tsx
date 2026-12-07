"use client";
// The frame every agent's dashboard shares. Rules: docs/agent-dashboard-guidelines.md
import { Sparkles } from "lucide-react";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";
import { ago } from "@/components/moncafe/parts";
import { PinButton, ScheduleControl } from "./AgentDashboard";
import { card } from "./pageParts";

/** Title, the period it covers, and the schedule and pin controls, with `actions` after them. Sections go inside. */
export function DashboardFrame({ d, subtitle, actions, children }: { d: Dashboard; subtitle?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] space-y-6 px-4 pt-4 pb-14 sm:px-8">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-page-title font-medium text-(--color-text-primary)">{d.title}</h1>
            {subtitle && <p className="mt-1 text-body-md text-(--color-text-secondary)">{subtitle}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <ScheduleControl d={d} />
            <PinButton d={d} />
            {actions}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

/** What the agent wrote on its last run. Only for figures that stay as they were on that run. */
export function AgentNote({ d, agent }: { d: Dashboard; agent: string }) {
  if (!d.live?.note) return null;
  // The same text goes to Telegram, where each line starts with an emoji.
  const text = d.live.note.replace(/^\p{Extended_Pictographic}️?\s*/gmu, "");
  return (
    <div className={cn(card, "flex gap-3 p-4")}>
      <Sparkles className="mt-0.5 size-4 shrink-0 text-(--color-primary)" aria-hidden />
      <div className="min-w-0 text-body-md">
        <p className="whitespace-pre-line text-(--color-text-primary)">{text}</p>
        <p className="mt-1 text-body-sm text-(--color-text-secondary)">
          {agent} · {ago(d.live.at)}
        </p>
      </div>
    </div>
  );
}

/** Around an Astryx Table, so every dashboard's tables look the same. Inside cells use div or span: p has its own text style. */
export function TableCard({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn(card, "overflow-hidden [--color-background-card:var(--color-background-secondary)] [&_td]:px-3 [&_th]:px-3 [&_th]:text-body-sm [&_th]:font-normal [&_th]:text-(--color-text-secondary)")}>{children}</div>
  );
}

"use client";
// The top of every Mon' Cafe agent screen, after ElevenLabs' agent pages (Mobbin): a breadcrumb row
// (Agents / name, its status, then the screen's actions on the right) and the agent's tabs underneath:
// Overview (what it does and how it's going), Workflow (the canvas) and Runs.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePlace } from "./place";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";

export type AgentTab = "overview" | "workflow" | "runs";

export function AgentHeader({ agentId, title, status, tab, runs, actions }: { agentId: string; title: React.ReactNode; status?: React.ReactNode; tab: AgentTab; runs?: number; actions?: React.ReactNode }) {
  const router = useRouter();
  const place = usePlace();
  return (
    <header className="shrink-0 border-b border-(--color-border-default) bg-(--color-background-secondary)">
      <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-2">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-body-md">
          <Link href={place.home} className="text-(--color-text-secondary) hover:text-(--color-text-primary)">
            {place.homeLabel}
          </Link>
          <span aria-hidden className="text-(--color-text-tertiary)">
            /
          </span>
          <span className="min-w-0 truncate font-medium text-(--color-text-primary)">{title}</span>
        </nav>
        {status}
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      <div className="px-2">
        {/* Each tab is its own page, so arrow keys only move between them; Enter or Space opens one. */}
        <Tabs activationMode="manual" value={tab} onValueChange={(v) => router.replace(place.agent(agentId, v === "overview" ? "" : `&tab=${v}`))}>
          <TabsList variant="line">
            <TabsTrigger value="overview" aria-controls="agent-panel">
              Overview
            </TabsTrigger>
            <TabsTrigger value="workflow" aria-controls="agent-panel">
              Workflow
            </TabsTrigger>
            <TabsTrigger value="runs" aria-controls="agent-panel">
              Runs
              {runs != null && <span className="tabular-nums text-(--color-text-secondary)">{runs}</span>}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </header>
  );
}

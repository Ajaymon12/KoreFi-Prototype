"use client";
// The top of every Mon' Cafe agent screen, after ElevenLabs' agent pages (Mobbin): a breadcrumb row
// (Agents / name, its status, then the screen's actions on the right) and the agent's tabs underneath:
// Overview (what it does and how it's going), Workflow (the canvas) and Runs.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TabList, Tab } from "@astryxdesign/core/TabList";

export type AgentTab = "overview" | "workflow" | "runs";

export function AgentHeader({ agentId, title, status, tab, runs, actions }: { agentId: string; title: React.ReactNode; status?: React.ReactNode; tab: AgentTab; runs?: number; actions?: React.ReactNode }) {
  const router = useRouter();
  return (
    <header className="shrink-0 border-b border-(--color-border-default) bg-(--color-background-secondary)">
      <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-2">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-body-md">
          <Link href="/agents" className="text-(--color-text-secondary) hover:text-(--color-text-primary)">
            Agents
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
        <TabList role="tablist" value={tab} onChange={(v) => router.replace(`/agent?id=${agentId}${v === "overview" ? "" : `&tab=${v}`}`)}>
          <Tab value="overview" label="Overview" panelId="agent-panel" />
          <Tab value="workflow" label="Workflow" panelId="agent-panel" />
          <Tab value="runs" label="Runs" panelId="agent-panel" endContent={runs != null ? <span className="tabular-nums text-(--color-text-secondary)">{runs}</span> : undefined} />
        </TabList>
      </div>
    </header>
  );
}

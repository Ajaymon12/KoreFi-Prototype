"use client";
// The top of every Mon' Cafe agent screen, after ElevenLabs' agent pages (Mobbin): a breadcrumb row
// (Agents / name, its status, then the screen's actions on the right) and the agent's tabs underneath:
// Overview (what it does and how it's going), Workflow (the canvas) and Runs.
import Link from "next/link";
import { ViewTransition } from "react";
import { useOpenTab } from "./AgentPanel";
import { usePlace } from "./place";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";

export type AgentTab = "overview" | "workflow" | "runs";

// Figma 720:55460: 16px labels, the open one dark over an orange line as wide as the word.
export const tabLook = "h-full px-0 pt-1 pb-3 text-[16px] group-data-[variant=line]/tabs-list:px-0 group-data-[variant=line]/tabs-list:after:inset-x-0! group-data-[variant=line]/tabs-list:after:bg-(--brand-900)";

export function AgentHeader({ title, status, tab, actions }: { title: React.ReactNode; status?: React.ReactNode; tab: AgentTab; actions?: React.ReactNode }) {
  const openTab = useOpenTab();
  const place = usePlace();
  return (
    <header className="shrink-0 border-b border-(--color-border-default) bg-white dark:bg-(--color-background-secondary)">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 sm:px-6">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-body-md">
          <Link href={place.home} transitionTypes={["back"]} className="text-(--color-text-secondary) hover:text-(--color-text-primary)">
            {place.homeLabel}
          </Link>
          <span aria-hidden className="text-(--color-text-tertiary)">
            /
          </span>
          <span className="min-w-0 truncate font-medium text-(--color-text-primary)">{title}</span>
        </nav>
        {status}
        <div className="ml-auto flex flex-wrap items-center gap-5">{actions}</div>
      </div>
      <div className="mt-4 px-4 sm:px-6">
        {/* Each tab is its own page, so arrow keys only move between them; Enter or Space opens one. */}
        <Tabs activationMode="manual" value={tab} onValueChange={(v) => openTab(v as AgentTab)}>
          <TabsList variant="line" className="gap-7 group-data-[orientation=horizontal]/tabs:h-[39px]">
            {(["overview", "workflow", "runs"] as const).map((t) => (
              <TabsTrigger key={t} value={t} aria-controls="agent-panel" className={cn(tabLook, "after:hidden")}>
                {t === "overview" ? "Overview" : t === "workflow" ? "Workflow" : "Runs"}
                {/* The line under the open tab, a real element so it can glide to the next one. */}
                {t === tab && (
                  <ViewTransition name="agent-tab-line" share="tab-line" default="none">
                    <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-(--brand-900)" />
                  </ViewTransition>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
    </header>
  );
}

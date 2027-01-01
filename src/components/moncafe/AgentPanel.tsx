"use client";
// What's under an agent's header. Changing tab slides it the way the tab is (moves.css) while the header stays put.
import { addTransitionType, createContext, startTransition, useCallback, useContext, useEffect, useState, ViewTransition } from "react";
import { Loader } from "lucide-react";
import { cn } from "@/lib/utils";
import { AgentHeader, type AgentTab } from "./AgentHeader";
import { usePlace } from "./place";

const TABS: AgentTab[] = ["overview", "workflow", "runs"];
const share = { on: "tab on", back: "tab back", default: "tab" };

/** Wraps the one element that is the tab's panel. */
export function PanelMove({ tab, children }: { tab: AgentTab; children: React.ReactNode }) {
  return (
    <ViewTransition key={tab} name="agent-panel" share={share} default="none">
      {children}
    </ViewTransition>
  );
}

const Open = createContext<(to: AgentTab) => void>(() => {});
/** Opens one of the agent's tabs. */
export const useOpenTab = () => useContext(Open);

/**
 * Holds which tab is open. The tab changes first and the address follows, because Next applies an address change
 * without a transition (and asks the server for nothing this way). An address that changes by itself (a link to a run,
 * Back) wins.
 */
export function AgentTabs({ agentId, tab: inAddress, children }: { agentId: string; tab: AgentTab; children: (tab: AgentTab) => React.ReactNode }) {
  const place = usePlace();
  const [picked, setPicked] = useState<{ from: AgentTab; to: AgentTab } | null>(null);
  if (picked && picked.from !== inAddress) setPicked(null); // The address has caught up.
  const tab = picked?.from === inAddress ? picked.to : inAddress;
  const open = useCallback(
    (to: AgentTab) => {
      if (to === tab) return;
      startTransition(() => {
        addTransitionType(TABS.indexOf(to) > TABS.indexOf(tab) ? "on" : "back");
        setPicked({ from: inAddress, to });
      });
    },
    [tab, inAddress],
  );
  useEffect(() => {
    if (tab !== inAddress) window.history.replaceState(null, "", `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${place.agent(agentId, tab === "overview" ? "" : `&tab=${tab}`)}`);
  }, [tab, inAddress, agentId, place]);
  return <Open.Provider value={open}>{children(tab)}</Open.Provider>;
}

/** A spinner that only shows once it has taken half a second: shorter waits have no flash of it. */
export function SlowSpinner({ className }: { className?: string }) {
  return (
    <span role="status" className="animate-[page-in_200ms_ease-out_500ms_backwards]">
      <Loader className={cn("text-(--color-text-tertiary) motion-safe:animate-spin", className)} aria-hidden />
      <span className="sr-only">Loading</span>
    </span>
  );
}

/** An agent opened straight from its address, before its details are here: the header is already in place. */
export function AgentLoading({ tab, title }: { tab: AgentTab; title?: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <AgentHeader tab={tab} title={title ?? ""} actions={<span className="h-[41px]" />} />
      <div id="agent-panel" role="tabpanel" className="grid min-h-0 flex-1 place-items-center bg-white dark:bg-(--color-background-primary)">
        <SlowSpinner className="size-6" />
      </div>
    </div>
  );
}

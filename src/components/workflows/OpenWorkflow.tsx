"use client";
import { useSearchParams } from "next/navigation";
import { AgentTabs } from "@/components/moncafe/AgentPanel";
import { FlowBuilder } from "@/components/moncafe/builder/FlowBuilder";
import { FlowOverview } from "@/components/moncafe/FlowOverview";
import { SetupNotice } from "@/components/moncafe/parts";

/** One workflow: its canvas, or its overview and runs. */
export function OpenWorkflow() {
  const q = useSearchParams();
  const id = q.get("id");
  const tab = q.get("tab");
  if (!id) return <SetupNotice className="m-6" error="That link doesn't say which workflow to open. Pick one under Workflows." />;
  return (
    <AgentTabs key={id} agentId={`flow:${id}`} tab={tab === "workflow" || tab === "runs" ? tab : "overview"}>
      {(shown) => (shown === "workflow" ? <FlowBuilder flowId={id} agentId={`flow:${id}`} runId={q.get("run")} /> : <FlowOverview flowId={id} agentId={`flow:${id}`} tab={shown} />)}
    </AgentTabs>
  );
}

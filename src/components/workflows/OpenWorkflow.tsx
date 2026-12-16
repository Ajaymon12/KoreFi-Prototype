"use client";
import { useSearchParams } from "next/navigation";
import { FlowBuilder } from "@/components/moncafe/builder/FlowBuilder";
import { FlowOverview } from "@/components/moncafe/FlowOverview";
import { SetupNotice } from "@/components/moncafe/parts";

/** One workflow: its canvas, or its overview and runs. */
export function OpenWorkflow() {
  const q = useSearchParams();
  const id = q.get("id");
  const tab = q.get("tab");
  if (!id) return <SetupNotice className="m-6" error="That link doesn't say which workflow to open. Pick one under Workflows." />;
  return tab === "workflow" ? <FlowBuilder key={id} flowId={id} agentId={`flow:${id}`} runId={q.get("run")} /> : <FlowOverview key={id} flowId={id} agentId={`flow:${id}`} tab={tab === "runs" ? "runs" : "overview"} />;
}

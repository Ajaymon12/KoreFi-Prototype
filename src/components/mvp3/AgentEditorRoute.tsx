"use client";
import { useSearchParams } from "next/navigation";
import { hasRuns } from "@/lib/mvp3/runs";
import { MONCAFE_SKILL_FLOWS, MonCafeAgent } from "@/components/moncafe/AgentFlow";
import { customerAgent } from "@/lib/moncafe/customer";
import { SetupNotice } from "@/components/moncafe/parts";
import { useAgents } from "./AgentsProvider";
import { useAccount } from "./AccountSwitcher";
import { isReal } from "@/lib/mvp3/accounts";
import { AgentOverview } from "./AgentOverview";
import { WorkflowEditor } from "./WorkflowEditor";
import { PayoutEditor } from "./PayoutEditor";

// /mvp3/agent?id=…: a live agent opens on its overview (summary and run history); &edit=1, drafts and
// learning agents open the workflow editor.
// Mon' Cafe: agents with a real flow (Chargeback recovery), flow:<id> and new-flow open the Activepieces-style
// agent screen instead (components/moncafe): Overview, Workflow (canvas) and Runs tabs.
export function AgentEditorRoute() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const { getWorkflow } = useAgents();
  const { account } = useAccount();
  const w = getWorkflow(id);
  if (isReal(account) && ((account.own ? !!customerAgent(id) : MONCAFE_SKILL_FLOWS.has(id)) || id.startsWith("flow:") || id === "new-flow")) {
    const t = params.get("tab");
    const tab = t === "workflow" || t === "runs" ? t : params.get("edit") ? "workflow" : "overview";
    return <MonCafeAgent key={id} id={id} tab={tab} runId={params.get("run")} w={account.own ? null : w} />;
  }
  // The rest are the samples' agents.
  if (account.own) return <SetupNotice className="m-6" error="That agent isn't here. Pick one under Agents." />;
  if (w && w.state === "live" && hasRuns(id) && !params.get("edit")) return <AgentOverview key={id} w={w} />;
  // Payout reconciliation has its own edit page: settings, instructions and a live preview (leadership flow 4).
  if (w && id === "payouts") return <PayoutEditor key={id} base={w} />;
  return <WorkflowEditor id={id} />;
}

"use client";
import { useSearchParams } from "next/navigation";
import { hasRuns } from "@/lib/mvp3/runs";
import { MONCAFE_SKILL_FLOWS, MonCafeAgent } from "@/components/moncafe/AgentFlow";
import { useAgents } from "./AgentsProvider";
import { useAccount } from "./AccountSwitcher";
import { AgentOverview } from "./AgentOverview";
import { WorkflowEditor } from "./WorkflowEditor";
import { PayoutEditor } from "./PayoutEditor";

// /mvp3/agent?id=…: a live agent opens on its overview (summary and run history); &edit=1, drafts and
// learning agents open the workflow editor.
// Mon' Cafe: agents with a real flow (Chargeback recovery), flow:<id> and new-flow open the Activepieces-style
// builder instead (components/moncafe).
export function AgentEditorRoute() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const { getWorkflow } = useAgents();
  const { account } = useAccount();
  if (account.id === "moncafe" && (MONCAFE_SKILL_FLOWS.has(id) || id.startsWith("flow:") || id === "new-flow")) return <MonCafeAgent key={id} id={id} />;
  const w = getWorkflow(id);
  if (w && w.state === "live" && hasRuns(id) && !params.get("edit")) return <AgentOverview key={id} w={w} />;
  // Payout reconciliation has its own edit page: settings, instructions and a live preview (leadership flow 4).
  if (w && id === "payouts") return <PayoutEditor key={id} base={w} />;
  return <WorkflowEditor id={id} />;
}

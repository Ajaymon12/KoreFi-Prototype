import "@/app/(mvp3)/(workspace)/workspace.css";
import { WorkflowsFrame } from "@/components/workflows/WorkflowsFrame";

// A customer's own workflows (proxy.api.ts lets them in; the demo's people use /agents). Mon' Cafe's agent screens,
// without the workspace around them, which still shows the demo's restaurants.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <WorkflowsFrame>{children}</WorkflowsFrame>;
}

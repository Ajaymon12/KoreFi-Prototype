import { ForOwn } from "@/components/mvp3/WorkspaceTop";
import { OwnHome } from "@/components/mvp3/OwnPages";
import { AgentHome } from "@/components/mvp3/AgentHome";

// /mvp3/home: the restaurant at a glance from what the agents read (Taco Pros only; others go back to /mvp3).
export default function Page() {
  return <ForOwn own={<OwnHome />}><AgentHome /></ForOwn>;
}

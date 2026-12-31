import { ViewTransition } from "react";
import "@/components/moncafe/moves.css";

// Templates remount on every navigation (layouts don't), so the old page hands over to the new one under the fixed
// shell. Links into an agent and back say which way they go (transitionTypes "on" and "back"); others only fade.
const way = { on: "page on", back: "page back", default: "page" };
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter={way} exit={way} default="none">
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </ViewTransition>
  );
}

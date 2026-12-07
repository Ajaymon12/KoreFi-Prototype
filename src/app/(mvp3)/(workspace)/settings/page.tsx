import { Suspense } from "react";
import { AgentSettings } from "@/components/mvp3/AgentSettings";

export default function Page() {
  return (
    <Suspense>
      <AgentSettings />
    </Suspense>
  );
}

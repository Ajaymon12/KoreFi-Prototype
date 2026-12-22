import { Suspense } from "react";
import { OpenWorkflow } from "@/components/workflows/OpenWorkflow";

// /workflows/open?id=<flow>&tab=workflow|runs&run=<run>. A query, not a dynamic segment, so the static export still builds.
export default function Page() {
  return (
    <Suspense>
      <OpenWorkflow />
    </Suspense>
  );
}

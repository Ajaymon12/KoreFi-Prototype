import { Setup } from "@/components/onboarding/Setup";

// Where a new restaurant's people land (proxy.api.ts keeps them here, since the workspace still shows the demo's
// restaurants): setup, then their sales.
export default function Welcome() {
  return <Setup />;
}

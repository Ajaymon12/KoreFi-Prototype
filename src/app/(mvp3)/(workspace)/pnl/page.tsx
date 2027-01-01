import { PnlPage } from "@/components/mvp3/reportViews";

// MVP 3 / P&L: /mvp2's P&L Summary as a page of its own (no State pill), beside Agents in the sidebar. The demo's only:
// customers are sent away from it (proxy.api.ts).
export default function Page() {
  return <PnlPage />;
}

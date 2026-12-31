import { ForOwn } from "@/components/mvp3/WorkspaceTop";
import { OwnPnl } from "@/components/mvp3/OwnPages";
import { PnlPage } from "@/components/mvp3/reportViews";

// MVP 3 / P&L: /mvp2's P&L Summary as a page of its own (no State pill), beside Agents in the sidebar.
export default function Page() {
  return <ForOwn own={<OwnPnl />}><PnlPage /></ForOwn>;
}

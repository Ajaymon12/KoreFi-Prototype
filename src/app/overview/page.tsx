import { CustomerDashboard } from "@/components/workflows/CustomerDashboard";

// A customer's dashboard (proxy.api.ts lets them in; the demo's people have /dashboards).
export default function Page() {
  return <CustomerDashboard />;
}

import type { Metadata } from "next";
import { SupplierInbox } from "@/components/moncafe/SupplierInbox";

// /supplier-inbox: for a customer demo, what the supplier sees after a manager approves an order on the phone.
export const metadata: Metadata = { title: "SJ Distributor inbox (demo)" };

export default function Page() {
  return <SupplierInbox />;
}

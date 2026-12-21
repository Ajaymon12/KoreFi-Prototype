import type { Metadata, Viewport } from "next";
import { StaffPage } from "@/components/moncafe/mobile/StaffPage";
import { asset } from "@/lib/asset";

// /mobile: KoreFi on the phone, for restaurant staff: today, their shifts, chats with KoreFi, and the stock count by
// talking or typing. It's practice: nothing is saved to the restaurant or sent. "Add to Home Screen" opens it full
// screen (public/mobile.webmanifest). Design: Figma "Staff" (884:30144). Outside (workspace) so it has no desktop frame.

export const metadata: Metadata = {
  title: "KoreFi",
  manifest: asset("/mobile.webmanifest"),
  icons: { apple: asset("/phone/apple-touch-icon.png") },
  appleWebApp: { capable: true, title: "KoreFi", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function Page() {
  return <StaffPage />;
}

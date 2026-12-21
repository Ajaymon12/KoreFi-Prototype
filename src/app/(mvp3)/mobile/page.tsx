import type { Metadata, Viewport } from "next";
import { CountPage } from "@/components/moncafe/mobile/CountPage";
import { asset } from "@/lib/asset";

// /mobile: KoreFi on the phone. For now it's the Inventory agent's stock count, by talking or typing, and it's practice:
// nothing is saved to the restaurant or sent. "Add to Home Screen" opens it full screen (public/mobile.webmanifest).
// Design: Figma "Mobile / Inventory agent, end to end" (809:7768). Outside (workspace) so it has no desktop frame.

export const metadata: Metadata = {
  title: "KoreFi",
  manifest: asset("/mobile.webmanifest"),
  icons: { apple: asset("/phone/apple-touch-icon.png") },
  appleWebApp: { capable: true, title: "KoreFi", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function Page() {
  return <CountPage />;
}

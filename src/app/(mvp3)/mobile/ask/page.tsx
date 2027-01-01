import type { Metadata, Viewport } from "next";
import { VoiceAssistant } from "@/components/moncafe/mobile/VoiceAssistant";

// /mobile/ask: the voice assistant for Mon' Cafe. Ask out loud, KoreFi answers out loud. The stock count is /mobile.
// Runs alongside the Telegram bot (same data and AI); neither replaces the other yet.
// Outside (workspace) so it has none of the desktop frame. "Add to Home Screen" opens it full screen.

export const metadata: Metadata = {
  title: "KoreFi",
  appleWebApp: { capable: true, title: "KoreFi", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function Page() {
  return <VoiceAssistant />;
}

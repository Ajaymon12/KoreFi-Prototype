import type { Metadata, Viewport } from "next";
import { StaffPage } from "@/components/moncafe/mobile/StaffPage";
import { asset } from "@/lib/asset";

// /mobile: KoreFi on the phone, for restaurant staff: today, their shifts, chats with KoreFi, and the stock count by
// talking or typing. It's practice: nothing is saved to the restaurant or sent. "Add to Home Screen" opens it full
// screen (public/mobile.webmanifest). Design: Figma "Staff" (884:30144). Outside (workspace) so it has no desktop frame.

/** An installed app on an iPhone shows this picture before the page loads, and only for its exact size: points, points, scale. */
const IPHONES = [[375, 667, 2], [414, 896, 2], [375, 812, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3], [414, 896, 3]] as const;

export const metadata: Metadata = {
  title: "KoreFi",
  manifest: asset("/mobile.webmanifest"),
  icons: { apple: asset("/phone/apple-touch-icon.png") },
  appleWebApp: { capable: true, title: "KoreFi", statusBarStyle: "default", startupImage: IPHONES.map(([w, h, x]) => ({ url: asset(`/phone/open-${w * x}x${h * x}.png`), media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${x}) and (orientation: portrait)` })) },
};

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function Page() {
  return <StaffPage />;
}

// Alerts on this phone. For now the app shows them itself while it's open, when something happens in practice. Alerts
// while it's closed need a push server; public/phone-sw.js is ready for them.
import { asset } from "@/lib/asset";
import type { Alert } from "@/lib/moncafe/staffPractice";

export const canAlert = () => typeof Notification !== "undefined" && "serviceWorker" in navigator;
export const alertsText = () => (!canAlert() ? "Add KoreFi to your phone first" : { granted: "On", denied: "Off in your phone’s settings", default: "Off" }[Notification.permission]);

/** From a tap. True when they said yes. */
export async function turnOnAlerts(): Promise<boolean> {
  if (!canAlert() || (await Notification.requestPermission()) !== "granted") return false;
  await navigator.serviceWorker.register(asset("/phone-sw.js"), { scope: asset("/mobile") }).catch(() => null);
  return true;
}
export async function showAlert(a: Alert) {
  if (!canAlert() || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker.getRegistration(asset("/mobile")).catch(() => undefined);
  await reg?.showNotification(a.title, { body: a.body, tag: a.chat, icon: asset("/phone/icon-192.png"), data: { chat: a.chat } }).catch(() => {});
}

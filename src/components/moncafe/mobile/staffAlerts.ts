// Alerts on this phone. In practice the app shows them itself while it's open. A signed-in manager also gets real ones
// from the server when staff share a count, with the app closed too (server/phones, public/phone-sw.js).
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

// ───────── From the server, for managers ─────────

const URL_ = "/api/moncafe/alerts";
const call = (method: string, body?: unknown) => fetch(URL_, { method, cache: "no-store", signal: AbortSignal.timeout(10_000), ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
const worker = () => navigator.serviceWorker.getRegistration(asset("/mobile")).catch(() => undefined);

/** Signs this phone up, or checks it still is. Needs a yes to alerts first. What's wrong, or "". */
export async function keepManagerAlerts(): Promise<string> {
  const failed = "Couldn’t turn on alerts. Check your connection and try again.";
  try {
    if (!canAlert() || !("PushManager" in window) || Notification.permission !== "granted") return "This phone isn’t set up for alerts yet.";
    const r = await call("GET");
    const { key, error } = (await r.json()) as { key?: string; error?: string };
    if (!key) return error ?? failed;
    const ours = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    await navigator.serviceWorker.register(asset("/phone-sw.js"), { scope: asset("/mobile") });
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !same(sub.options.applicationServerKey, ours)) sub = (await sub.unsubscribe(), null);
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ours });
    return (await call("POST", sub.toJSON())).ok ? "" : failed;
  } catch (e) {
    console.warn("[alerts]", e);
    return failed;
  }
}
/** From a tap. What's wrong, or "". */
export async function turnOnManagerAlerts(): Promise<string> {
  if (!(await turnOnAlerts())) return canAlert() && Notification.permission === "denied" ? "Alerts are off in your phone’s settings." : "Alerts are still off.";
  return keepManagerAlerts();
}
/** Signing out, or someone else is signed in now: this phone hears nothing more. */
export async function stopManagerAlerts() {
  try {
    const sub = canAlert() ? await (await worker())?.pushManager?.getSubscription() : null;
    if (!sub) return;
    await call("DELETE", { endpoint: sub.endpoint }).catch(() => null);
    await sub.unsubscribe();
  } catch {} // The server also forgets a phone that no longer answers.
}
export async function testManagerAlert(): Promise<string> {
  const r = (await call("POST", { test: true }).then((x) => x.json(), () => null)) as { sent?: number; error?: string } | null;
  return r?.sent ? "Sent. It should arrive in a few seconds." : (r?.error ?? "It didn’t go through. Turn alerts off and on in your phone’s settings, then try again.");
}

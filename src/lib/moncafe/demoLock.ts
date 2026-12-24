"use client";
// For a customer demo: only the stock count is open, on the phone and on the desktop, and the rest says it's being built.
// On for a whole site with NEXT_PUBLIC_DEMO_LOCK=1 (built in, so changing it needs a new deploy). To get to the rest in one
// browser, open any page with ?unlock=1, and ?unlock=0 to lock it again. It only tidies the screen: it isn't access control.
import { useSyncExternalStore } from "react";

const KEY = "kf-demo-unlock";
const ON = process.env.NEXT_PUBLIC_DEMO_LOCK === "1";
/** The dashboard that stays open. */
export const OPEN_DASHBOARD = "dash-inventory";
export const NEXT = "We’re building this next";

function read(): boolean {
  if (!ON) return false;
  try {
    const q = new URLSearchParams(window.location.search).get("unlock");
    if (q === "1") localStorage.setItem(KEY, "1");
    if (q === "0") localStorage.removeItem(KEY);
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}
const noop = () => () => {};
export const useDemoLock = () => useSyncExternalStore(noop, read, () => ON);

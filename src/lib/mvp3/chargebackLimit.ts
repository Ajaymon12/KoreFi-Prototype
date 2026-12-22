"use client";
import { useCallback, useSyncExternalStore } from "react";
import { LIMIT } from "./masaFixture";

// The owner's chargeback limit: an outlet whose chargebacks go over this share of its app sales is flagged, on the
// Chargebacks dashboard and in the weekly email. Set on the dashboard (Chargebacks by outlet › "Over your 1% limit").
// Prototype: kept in this browser per restaurant, like the owner's pins; LIMIT is the starting value.

const keyOf = (account: string) => `korefi.mvp3.chargebackLimit.${account}`;
const listeners = new Set<() => void>();
/** Picks that couldn't be stored (private mode): they last for this visit. */
const picked = new Map<string, number>();

/** A share of sales the owner can set: 0 to 100, one decimal (rates are shown with one). Null when it isn't a number. */
export function parseLimit(text: string): number | null {
  const n = Number(text.trim());
  return text.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
}

function read(account: string): number {
  const unsaved = picked.get(account);
  if (unsaved !== undefined) return unsaved;
  try {
    return parseLimit(window.localStorage.getItem(keyOf(account)) ?? "") ?? LIMIT;
  } catch {
    return LIMIT;
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener("storage", fn); // changed in another tab
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

export function useChargebackLimit(account: string): [number, (limit: number) => void] {
  const limit = useSyncExternalStore(subscribe, () => read(account), () => LIMIT);
  const setLimit = useCallback(
    (n: number) => {
      try {
        window.localStorage.setItem(keyOf(account), String(n));
        picked.delete(account);
      } catch {
        picked.set(account, n);
      }
      listeners.forEach((fn) => fn());
    },
    [account],
  );
  return [limit, setLimit];
}

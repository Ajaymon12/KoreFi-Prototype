"use client";
import { useSyncExternalStore } from "react";

// A side menu folded to icons, remembered per browser. Shared by the workspace's menu and a customer's.

const KEY = "kf-mvp3-sidebar";
const listeners = new Set<() => void>();
export const readNarrow = () => {
  try {
    return localStorage.getItem(KEY) === "narrow";
  } catch {
    return false;
  }
};
export const setNarrow = (v: boolean) => {
  try {
    localStorage.setItem(KEY, v ? "narrow" : "wide");
  } catch {}
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useNarrow = () => useSyncExternalStore(subscribe, readNarrow, () => false);

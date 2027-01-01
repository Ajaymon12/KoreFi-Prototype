"use client";
// Starts practice again: the counts and approved orders at these outlets go, here and in the Google Sheet, and only then the phone's own day.
import { useState, type ReactNode } from "react";
import { Button } from "./phoneParts";

export function ClearStock({ outlets, before, onCleared, children }: { outlets: string[]; /** Waited for first. */ before?: () => Promise<void>; onCleared: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const clear = async () => {
    setBusy(true);
    setProblem("");
    await before?.();
    const res = await fetch("/api/moncafe/stock", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outlets }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
    const r = (await res?.json().catch(() => null)) as { sheet?: "updated" | "failed" | "off"; error?: string } | null;
    setBusy(false);
    if (!res?.ok) return setProblem(r?.error ?? "Couldn’t clear it. Check your connection and try again.");
    if (r?.sheet === "failed") return setProblem("Couldn’t reach the Google Sheet, so nothing was cleared. Try again.");
    onCleared();
  };
  return (
    <>
      {problem && <p role="alert" className="text-center text-[15px] leading-5 text-[#b84a06]">{problem}</p>}
      <Button kind="glass" disabled={busy} onClick={() => void clear()}>{busy ? "Clearing the count and the sheet" : children}</Button>
    </>
  );
}

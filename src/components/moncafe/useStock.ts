"use client";
// The stock from the counts staff share, kept up to date by itself: the manager's phone app and the desktop's Stock & orders.
import { useEffect, useRef, useState } from "react";
import { stockKey } from "@/lib/moncafe/managerPractice";
import type { OutletStock } from "@/lib/moncafe/stock";

/** The newest stock at each outlet. Looks for a new count while the page is open and in view. `all` null: still loading. */
/** `onNew`: a count that came in while it was open. `every`: how often to look, in ms. */
export function useStock(onNew?: (o: OutletStock) => void, every = 8_000) {
  const news = useRef(onNew);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    news.current = onNew;
  });
  const [all, setAll] = useState<OutletStock[] | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let on = true;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch("/api/moncafe/stock", { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const r = (await res?.json().catch(() => null)) as { outlets?: OutletStock[]; error?: string } | null;
      if (!on) return;
      if (r?.outlets) {
        setAll(r.outlets);
        const fresh = known.current && r.outlets.find((o) => !known.current!.has(stockKey(o)));
        known.current = new Set(r.outlets.map(stockKey));
        if (fresh) news.current?.(fresh);
      }
      setProblem(r?.outlets ? "" : res && res.status < 500 && r?.error ? r.error : "Couldn’t load the stock. Trying again.");
    };
    void load();
    const t = setInterval(load, every);
    document.addEventListener("visibilitychange", load);
    return () => {
      on = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [every]);
  const update = (o: OutletStock) => setAll((l) => (l ?? []).map((x) => (x.outlet === o.outlet ? o : x)));
  const drop = (outlets: string[]) => setAll((l) => l && l.filter((x) => !outlets.includes(x.outlet)));
  return { all, problem, update, drop };
}

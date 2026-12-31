"use client";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type CountTab<K extends string> = { key: K; label: string; count?: number; /** Something in this tab needs a look: "1 to check". */ alert?: string };

// Underlined tabs with a count chip (Mercury Bill Pay: "Inbox 1 · Needs approval · Scheduled 1").
export function CountTabs<K extends string>({ tabs, value, onChange, label }: { tabs: CountTab<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  const row = useRef<HTMLDivElement>(null);
  // In a narrow column the row scrolls, and the open tab comes into view.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    // Runs once now, and again when a side panel changes the row's width.
    const seen = new ResizeObserver(() => {
      const tab = el.querySelector('[aria-selected="true"]');
      if (!tab) return;
      const [a, b] = [el.getBoundingClientRect(), tab.getBoundingClientRect()];
      if (b.left < a.left || b.right > a.right) el.scrollLeft += b.left - a.left - 24;
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [value]);
  return (
    <div ref={row} role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto border-b border-(--color-border-default)">
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={cn(
              "-mb-px flex h-11 shrink-0 items-center gap-1.5 border-b-2 text-body-lg outline-none transition-colors focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)",
              active ? "border-(--color-primary) text-(--color-text-primary)" : "border-transparent text-(--color-text-secondary) hover:text-(--color-text-primary)",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("rounded-circle px-2 py-0.5 text-body-sm tabular-nums", t.alert ? "bg-(--color-warning-light) text-(--color-text-warning)" : active ? "bg-(--brand-300) text-(--color-text-primary)" : "bg-(--color-neutral-lightest) text-(--color-text-secondary)")}>
                {t.count}
                {t.alert && ` · ${t.alert}`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

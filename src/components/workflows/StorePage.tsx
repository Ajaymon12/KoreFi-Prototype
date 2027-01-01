"use client";
// What a customer's dashboards share: the title bar, and the period and group of stores to show.
import { useMemo, useState } from "react";
import { CalendarDays, Store } from "lucide-react";
import { PickOne } from "@/components/mvp3/controls";
import { PageHeader } from "@/components/shell/PageHeader";
import { dayRange, PAYOUT_APPS, periodsFor, weeksIn, type PayoutApp, type StorePayouts } from "@/lib/moncafe/storePayouts";

type Group = "all" | "corporate" | "franchise";

/** `last`: opens on the newest whole week, as Home does, not the last 4 weeks. */
export function useStoreFilters(data: StorePayouts, last = false) {
  // Any single week too, newest first.
  const periods = useMemo(() => {
    const [longer, weeks] = [periodsFor(data.from, data.to), weeksIn(data.from, data.to).reverse().map((w) => ({ id: w.from, label: dayRange(w.from, w.to), ...w }))];
    return last ? [...weeks.slice(0, 1), ...longer.filter((p) => p.id !== "1w" || p.from !== weeks[0]?.from), ...weeks.slice(1)] : [...longer, ...weeks];
  }, [data, last]);
  const [app, setApp] = useState<PayoutApp | "all">("all");
  const [id, setId] = useState(periods[0].id);
  const [group, setGroup] = useState<Group>("all");
  const kinds = data.stores.some((s) => s.franchise) && data.stores.some((s) => s.franchise === false);
  return {
    period: periods.find((p) => p.id === id) ?? periods[0],
    group,
    app,
    /** Add beside `filters` where one app can be shown alone. */
    appFilter: <PickOne<PayoutApp | "all"> raised label="Delivery app" hideLabel value={app} onChange={setApp} options={[{ value: "all", label: "All apps" }, ...PAYOUT_APPS.map((a) => ({ value: a, label: a }))]} />,
    /** The names of the stores to show. */
    stores: new Set(data.stores.filter((s) => group === "all" || s.franchise === (group === "franchise")).map((s) => s.name)),
    filters: (
      <>
        <PickOne raised icon={CalendarDays} label="Period" hideLabel value={id} onChange={setId} options={periods.map((p) => ({ value: p.id, label: p.label }))} />
        {kinds && (
          <PickOne<Group>
            raised
            icon={Store}
            label="Stores"
            hideLabel
            value={group}
            onChange={setGroup}
            options={[
              { value: "all", label: "All stores" },
              { value: "corporate", label: "Corporate stores" },
              { value: "franchise", label: "Franchise stores" },
            ]}
          />
        )}
      </>
    ),
  };
}

/** `from`: where its figures come from, said at the bottom. */
export function StorePage({ title, filters, from, children }: { title: string; filters: React.ReactNode; from?: string; children: React.ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 px-4 pt-4 pb-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">{filters}</div>
          {children}
          {from && <p className="text-body-sm text-(--color-text-secondary)">{from}</p>}
        </div>
      </div>
    </>
  );
}

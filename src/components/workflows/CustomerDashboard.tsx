"use client";
// A customer's dashboards, one for each agent (lib/mvp3/accounts OWN_DASHES), from their delivery payout reports. Without those: the sales they've uploaded. Until there are some, it says what the page is for.
import { useState } from "react";
import { Loader } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { SetupNotice } from "@/components/moncafe/parts";
import { SalesLook } from "@/components/onboarding/SalesLook";
import { day, SalesUpload } from "@/components/onboarding/SalesUpload";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { cn } from "@/lib/utils";
import { DashboardIllustration } from "./DashboardIllustration";
import { UnusualDaysDashboard } from "./StoreChecks";
import { OffersDashboard } from "./StoreOffers";
import { StorePayoutsDashboard } from "./StorePayoutsDashboard";

export function CustomerDashboard({ id }: { id: string }) {
  const me = useMe();
  const sales = useMc(() => mc.sales());
  const payouts = useMc(() => mc.storePayouts());
  const [adding, setAdding] = useState(false);
  const canEdit = !!me && allows(me, "editor");
  const s = sales.data;

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !payouts.data && "overflow-y-auto")}>
      {payouts.data ? (
        id === "dash-offers" ? <OffersDashboard data={payouts.data} onChanged={payouts.reload} /> : id === "dash-alerts" ? <UnusualDaysDashboard data={payouts.data} /> : <StorePayoutsDashboard data={payouts.data} />
      ) : payouts.error ? (
        <div className="mx-auto w-full max-w-[880px] px-4 py-8 sm:px-6"><SetupNotice error={payouts.error.message} /></div>
      ) : sales.error ? (
        <div className="mx-auto w-full max-w-[880px] px-4 py-8 sm:px-6"><SetupNotice error={sales.error.message} /></div>
      ) : !me || payouts.loading || (sales.loading && !s) ? (
        <Loader className="m-auto size-6 animate-spin text-(--color-text-tertiary)" aria-label="Loading your dashboard" />
      ) : s ? (
        <div className="mx-auto w-full max-w-[880px] space-y-6 px-4 py-8 sm:px-6">
          <header className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-1 basis-72">
              <h1 className="text-page-title">Dashboard</h1>
              <p className="mt-1 text-(--color-text-secondary)">{`Your uploaded sales, ${s.from === s.to ? day(s.from) : `${day(s.from)} to ${day(s.to)}`}`}</p>
            </div>
            {canEdit && <Button variant="outline" onClick={() => setAdding(true)}>Add or change sales</Button>}
          </header>
          <div className="rounded-large border border-(--color-border-default) p-4 sm:p-5"><SalesLook s={s} /></div>
        </div>
      ) : (
        <section aria-labelledby="empty-h" className="m-auto flex w-full max-w-[460px] flex-col items-center px-6 py-10 text-center">
          <DashboardIllustration className="w-full max-w-[340px]" />
          <h1 id="empty-h" className="mt-6 text-page-title">This is your dashboard</h1>
          <p className="mt-2 text-balance text-(--color-text-secondary)">See how your restaurant is doing: your total sales, your best day, and how each outlet and channel compares.</p>
          {canEdit ? (
            <>
              <p className="mt-2 text-balance text-(--color-text-secondary)">Add your sales from an Excel or CSV file and it fills in.</p>
              <Button className="mt-6" onClick={() => setAdding(true)}>Add sales</Button>
            </>
          ) : (
            <p className="mt-2 text-balance text-(--color-text-secondary)">It fills in once an owner or manager adds your sales.</p>
          )}
        </section>
      )}

      {adding && me && (
        <Dialog open onOpenChange={(o) => !o && setAdding(false)}>
          <DialogContent className="sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle>{s ? "Add or change sales" : "Add sales"}</DialogTitle>
              <DialogDescription>You&apos;ll see what KoreFi read before anything is saved.</DialogDescription>
            </DialogHeader>
            <SalesUpload
              me={me}
              onChange={() => {
                setAdding(false);
                sales.reload();
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

"use client";
// Integrations → a scheduling app (7shifts, Homebase, When I Work, Deputy, Sling), Mon' Cafe only. None of them is
// connected by API yet: agents that need staff or shifts ask for a file (CSV, Excel or a Google Sheet link) in the
// KoreFi chat or on Telegram instead (server/files). The restaurant's own app is kept with the knowledge (schedulingApp).
import { useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { mc, sampleFileUrl, useMc } from "@/lib/moncafe/client";
import { SCHEDULING_APPS, type SchedulingAppId } from "@/lib/moncafe/knowledge";
import { SchedulingAppMark, SetupNotice } from "./parts";

export const SCHEDULING_APP_IDS = SCHEDULING_APPS.filter((a) => a.id !== "none").map((a) => a.id);
export const isSchedulingApp = (id: string | null): id is SchedulingAppId => !!id && (SCHEDULING_APP_IDS as string[]).includes(id);

export function SchedulingAppDetail({ app, onBack, onSheets }: { app: SchedulingAppId; onBack: () => void; onSheets: () => void }) {
  const a = SCHEDULING_APPS.find((x) => x.id === app)!;
  const knowledge = useMc(() => mc.knowledge(), "", "knowledge");
  const last = useMc(() => mc.fileInfo("staff"));
  const [saving, setSaving] = useState(false);
  const ours = knowledge.data?.schedulingApp === app;
  const choose = async () => {
    setSaving(true);
    await mc.saveKnowledge({ schedulingApp: app }).catch(() => null);
    knowledge.reload();
    setSaving(false);
  };

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pt-4 pb-14 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-md">
        <button type="button" onClick={onBack} className="rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          Integrations
        </button>
        <ChevronRight className="size-3.5 text-(--color-text-tertiary)" aria-hidden />
        <span className="text-(--color-text-primary)">{a.name}</span>
      </nav>

      <header className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <SchedulingAppMark name={a.name} size={64} />
          <h2 className="mt-4 text-page-title font-medium text-(--color-text-primary)">{a.name}</h2>
          <p className="mt-1 text-body-lg text-(--color-text-secondary)">Your staff, their availability and the week&apos;s shifts, for the schedule and ordering agents.</p>
        </div>
        <span className="text-body-md text-(--color-text-secondary)">Not connected · send files instead</span>
      </header>

      {knowledge.error && <SetupNotice className="mt-8" error={knowledge.error.message} />}

      <section className="mt-10 text-body-md text-(--color-text-secondary)">
        <h3 className="font-medium text-(--color-text-primary)">Connect by API</h3>
        <p className="mt-2">Connecting {a.name} needs {a.api}. That connection isn&apos;t built yet.</p>
        <label className="mt-3 flex max-w-[480px] flex-col gap-1.5">
          <span className="text-body-sm text-(--color-text-secondary)">API access token</span>
          <input disabled placeholder="Coming soon" className="h-9 rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) px-3 text-body-md text-(--color-text-tertiary)" />
        </label>
      </section>

      <section className="mt-10 text-body-md text-(--color-text-secondary)">
        <h3 className="font-medium text-(--color-text-primary)">Send files instead</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Export {a.export}, or keep the list in a Google Sheet.</li>
          <li>When an agent needs it, it asks in the KoreFi chat and on Telegram. Drop the file or paste the Sheet link in either.</li>
          <li>The staff list needs Name, Outlet, Role, Days, From, To and Max hours, plus Phone for reminder calls. Other column names {a.name} uses, like Employee, Location or Position, work too.</li>
        </ol>
        <p className="mt-3">
          {last.data ? `Last staff list: ${last.data.name}, ${last.data.rows} people, sent ${last.data.sheet ? "as a Google Sheet" : last.data.from === "telegram" ? "on Telegram" : "in the KoreFi chat"} ${new Date(last.data.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : "No staff list sent yet."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={sampleFileUrl("staff")}>
            <Button type="secondary" size="small" iconLeft={<Download className="size-4" aria-hidden />}>
              Download a sample staff list
            </Button>
          </a>
          <Button type="secondary" size="small" onClick={onSheets}>
            Google Sheets
          </Button>
        </div>
      </section>

      <section className="mt-10 text-body-md text-(--color-text-secondary)">
        <h3 className="font-medium text-(--color-text-primary)">Your scheduling app</h3>
        {ours ? (
          <p className="mt-2">Mon&apos; Cafe schedules in {a.name}. Agents ask for its export by name.</p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p>Do you schedule in {a.name}? Agents will ask for its export by name.</p>
            <Button type="secondary" size="small" disabled={saving || !knowledge.data} onClick={() => void choose()}>
              We use {a.name}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}

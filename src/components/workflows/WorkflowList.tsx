"use client";
// A customer's workflows: make one, copy one, delete one, and open one to change, test and publish it (FlowBuilder).
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Loader, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { PieceLogo } from "@/components/moncafe/builder/ui";
import { SetupNotice } from "@/components/moncafe/parts";
import { CUSTOMER } from "@/components/moncafe/place";
import { customerTemplates } from "@/lib/moncafe/customer";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { hasDraftChanges, toSteps, triggerLabel, type FlowView } from "@/lib/moncafe/pieces";
import { canMessage } from "@/lib/moncafe/setup";

const open = (f: FlowView, tab = "") => CUSTOMER.agent(`flow:${f.id}`, tab);

export function WorkflowList() {
  const router = useRouter();
  const me = useMe();
  const flows = useMc(() => mc.flows(), "", "flows");
  const setup = useMc(() => mc.setup());
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<FlowView | null>(null);
  const canEdit = !!me && allows(me, "editor");
  const list = flows.data;

  const go = async (what: string, make: () => Promise<FlowView>) => {
    setBusy(what);
    setError("");
    try {
      router.push(open(await make(), "&tab=workflow"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };
  const remove = async (f: FlowView) => {
    setBusy(f.id);
    setError("");
    try {
      await mc.deleteFlow(f.id);
      flows.setData((l) => (l ?? []).filter((x) => x.id !== f.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
    setRemoving(null);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[880px] space-y-6 px-4 py-8 sm:px-6">
        <header className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-page-title">Workflows</h1>
            <p className="mt-1 text-(--color-text-secondary)">Jobs KoreFi does for you, on a schedule or when something happens.</p>
          </div>
          {canEdit && !!list?.length && !creating && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden />
              Create workflow
            </Button>
          )}
        </header>

        {canEdit && setup.data && !canMessage(setup.data.messaging) && (
          <p className="rounded-large bg-(--color-warning-lightest) px-4 py-3 text-body-md">
            KoreFi doesn&apos;t know where to message you yet, so workflows can&apos;t send you anything.{" "}
            <Link href="/welcome" className="font-medium underline underline-offset-2">Connect Telegram or Sendblue in Setup</Link>
          </p>
        )}
        {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
        {flows.error && <SetupNotice error={flows.error.message} />}

        {canEdit && list && (creating || !list.length) && (
          <section aria-labelledby="new-h">
            <div className="flex items-center gap-3">
              <h2 id="new-h" className="flex-1 text-subtitle-md font-medium">{list.length ? "Create a workflow" : "Create your first workflow"}</h2>
              {list.length > 0 && <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>Cancel</Button>}
            </div>
            <p className="mt-1 text-(--color-text-secondary)">Start from one of these and change anything. Nothing runs on its own until you publish it.</p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {customerTemplates().map((t) => (
                <li key={t.id}>
                  <button type="button" disabled={!!busy} onClick={() => void go(t.id, () => mc.createFlow(t.id))} className="flex h-full w-full flex-col gap-2 rounded-large border border-(--color-border-default) p-4 text-left outline-none hover:border-(--color-border-darker) hover:bg-(--color-neutral-lightest) focus-visible:outline-2 disabled:opacity-60">
                    <span className="mb-1 flex gap-1.5">
                      {[...new Set(t.steps.map((s) => s.piece))].map((p) => (
                        <PieceLogo key={p} piece={p} size={28} />
                      ))}
                    </span>
                    <span className="text-body-md font-medium">{busy === t.id ? "Creating…" : t.name}</span>
                    <span className="text-body-md text-(--color-text-secondary)">{t.blurb}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!list && !flows.error && <Loader className="mx-auto size-6 animate-spin text-(--color-text-tertiary)" aria-label="Loading workflows" />}
        {list && !list.length && me && !canEdit && <p className="text-(--color-text-secondary)">There are no workflows yet. An owner or manager can create one.</p>}
        {!!list?.length && (
          <ul className="divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
            {list.map((f) => (
              <li key={f.id} className="relative flex items-center gap-3 px-4 py-3 hover:bg-(--color-neutral-lightest)">
                <PieceLogo piece={toSteps(f.definition)[0].piece} size={36} />
                <div className="min-w-0 flex-1">
                  {/* The whole row opens it; the buttons sit above this link. */}
                  <Link href={open(f, f.state?.published ? "" : "&tab=workflow")} className="block truncate text-body-md font-medium after:absolute after:inset-0">{f.name}</Link>
                  <p className="truncate text-body-sm text-(--color-text-secondary)">{triggerLabel(f.definition)}</p>
                </div>
                <Status flow={f} />
                {canEdit && (
                  <div className="relative z-10 flex">
                    <Button variant="ghost" size="sm" disabled={!!busy} aria-label={`Duplicate ${f.name}`} onClick={() => void go(f.id, () => mc.duplicateFlow(f.id))}>
                      <Copy className="size-4" aria-hidden />
                      <span className="hidden sm:inline">Duplicate</span>
                    </Button>
                    <Button variant="ghost" size="icon-sm" disabled={!!busy} aria-label={`Delete ${f.name}`} onClick={() => setRemoving(f)}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {removing && (
        <Dialog open onOpenChange={(o) => !o && !busy && setRemoving(null)}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Delete {removing.name}?</DialogTitle>
              <DialogDescription>{removing.enabled ? "It stops running straight away. " : ""}Its steps and past runs are deleted too, and can&apos;t be brought back.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={!!busy} onClick={() => setRemoving(null)}>Keep it</Button>
              <Button variant="destructive" disabled={!!busy} onClick={() => void remove(removing)}>{busy ? "Deleting…" : "Delete"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function Status({ flow: f }: { flow: FlowView }) {
  if (!f.state?.published) return <Badge variant="secondary">Not published</Badge>;
  if (!f.enabled) return <Badge variant="secondary">Paused</Badge>;
  return hasDraftChanges(f) ? <Badge variant="warning">Running, with changes not live</Badge> : <Badge variant="success">Running</Badge>;
}

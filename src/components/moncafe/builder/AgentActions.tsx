"use client";
// The agent screen's status and actions, the same on every tab (Overview, Workflow, Runs) so nothing moves
// when the owner switches tabs: status · Runs on its own · Versions · Duplicate · Run now · Publish. Viewers get Versions only.
// Run now runs the latest edits (the draft) straight away; Publish makes them the version that runs on its
// own, asking the owner to approve steps that send to someone first (ApproveDialog, lib/moncafe/access).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader, Play } from "lucide-react";
import { Badge } from "@/components/shadcn/badge";
import { Switch } from "@/components/shadcn/switch";
import { DropdownMenuItem } from "@/components/shadcn/dropdown-menu";
import { TipButton } from "@/components/mvp3/controls";
import { mc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { missing, sameFlow, toSteps, type FlowDefinition, type FlowView, type RunView } from "@/lib/moncafe/pieces";
import { pendingApproval } from "@/lib/moncafe/access";
import { ApproveDialog } from "./ApproveDialog";
import { Versions } from "./Versions";
import { usePlace } from "../place";

export function AgentStatus({ flow, draft, saving }: { flow: FlowView; draft: FlowDefinition; saving?: boolean | null }) {
  const { customer } = usePlace();
  const unpublished = !sameFlow(flow.state?.published, draft);
  return (
    <span className="flex items-center gap-2">
      {/* Running or paused is the switch's to say: only work that isn't live yet gets a badge. */}
      {unpublished && <Badge variant="warning">{flow.state?.published ? "Changes not live" : customer ? "Not published" : "Not set up yet"}</Badge>}
      {saving != null && <span className="text-body-sm text-(--color-text-tertiary)">{saving ? "Saving…" : "Saved"}</span>}
    </span>
  );
}

// The orange glass button (Figma 720:55456).
const runLook = "h-[41px] gap-2 rounded-medium bg-linear-to-b from-[#fa934e] via-(--brand-900) to-[#bd4b00] pr-5 pl-4 font-normal text-white shadow-[0_3px_9px_rgb(31_28_26/0.2),inset_0_-3px_6px_rgb(255_157_92/0.16),inset_0_1.2px_0.8px_rgb(255_255_255/0.34)] hover:brightness-105";

type Props = {
  flow: FlowView;
  draft: FlowDefinition;
  setFlow: (f: FlowView) => void;
  /** Save unsaved edits first (the builder). */
  save?: () => Promise<void>;
  onRan: (r: RunView) => void;
  onRestored: (f: FlowView, n: number) => void;
  toast: (text: string) => void;
};

export function AgentActions({ flow, draft, setFlow, save, onRan, onRestored, toast }: Props) {
  const [busy, setBusy] = useState<"run" | "publish" | "copy" | null>(null);
  const router = useRouter();
  const me = useMe();
  const place = usePlace();
  const [approving, setApproving] = useState(false);
  const steps = toSteps(draft);
  const unpublished = !sameFlow(flow.state?.published, draft);
  const incomplete = steps.filter((s, i) => missing(s, i === 0).length).length;
  const pending = pendingApproval(flow.state, draft);
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e));

  const run = async () => {
    setBusy("run");
    try {
      await save?.();
      onRan(await mc.runFlow(flow.id));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const publish = async (approve: string[] = []) => {
    if (pending.length && !approve.length) return setApproving(true);
    setBusy("publish");
    try {
      await save?.();
      setFlow(await mc.publish(flow.id, approve));
      setApproving(false);
      toast(approve.length ? `Approved ${approve.length} step${approve.length > 1 ? "s" : ""} and published. This version runs on its own now` : "Published. This version runs on its own now");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const restore = async (n: number) => {
    try {
      onRestored(await mc.restoreVersion(flow.id, n), n);
    } catch (e) {
      fail(e);
    }
  };
  const duplicate = async () => {
    setBusy("copy");
    try {
      await save?.();
      const copy = await mc.duplicateFlow(flow.id);
      router.push(place.agent(`flow:${copy.id}`, "&tab=workflow"));
    } catch (e) {
      fail(e);
      setBusy(null);
    }
  };
  const toggle = async () => {
    try {
      setFlow(await mc.saveFlow(flow.id, { enabled: !flow.enabled }));
      toast(flow.enabled ? "Paused. It won't run on its own" : "On. It runs on its own again");
    } catch (e) {
      fail(e);
    }
  };

  const versions = (canRestore: boolean) => <Versions versions={flow.state?.versions ?? []} live={flow.state?.published} draft={draft} canRestore={canRestore} onRestore={restore} />;
  if (!me) return null;
  if (!allows(me, "editor"))
    return (
      <>
        {versions(false)}
        <Badge variant="secondary">View only</Badge>
      </>
    );

  return (
    <>
      <span className="flex items-center gap-2 text-body-md text-(--color-text-primary)">
        <Switch className="data-[state=checked]:bg-(--brand-900) data-[state=checked]:shadow-[inset_0_1.5px_3px_rgb(0_0_0/0.35)]" aria-label="Runs on its own" checked={!!flow.state?.published && flow.enabled} disabled={!flow.state?.published} onCheckedChange={toggle} />
        Runs on its own
      </span>
      <Versions
        versions={flow.state?.versions ?? []}
        live={flow.state?.published}
        draft={draft}
        canRestore
        onRestore={restore}
        menu={
          <DropdownMenuItem disabled={busy === "copy"} onSelect={duplicate} title="Makes a copy, switched off, that you can change without touching this one">
            <Copy className="size-4" aria-hidden />
            Duplicate
          </DropdownMenuItem>
        }
      />
      <TipButton className={runLook} disabled={busy === "run"} tip={place.customer ? "Runs it once now, with your latest edits. Messages in it really are sent" : unpublished && flow.state?.published ? "Runs your latest edits now, as a test. Publish makes them the version that runs on its own" : "Runs it once now"} onClick={run}>
        {busy === "run" ? <Loader className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
        {busy === "run" ? (place.customer ? "Testing…" : "Running…") : place.customer ? "Test" : "Run now"}
      </TipButton>
      {unpublished && <TipButton className="h-[41px] px-4" disabled={busy === "publish" || incomplete > 0} tip={incomplete ? `Finish ${incomplete} step${incomplete > 1 ? "s" : ""} first` : "Make this version the one that runs on its own"} onClick={() => publish()}>{busy === "publish" ? "Publishing…" : "Publish"}</TipButton>}
      {approving && <ApproveDialog definition={draft} steps={steps} pending={pending} busy={busy === "publish"} onApprove={() => publish(pending.map((s) => s.name))} onClose={() => setApproving(false)} />}
    </>
  );
}

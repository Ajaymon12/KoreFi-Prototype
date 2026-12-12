"use client";
// The agent screen's status and actions, the same on every tab (Overview, Workflow, Runs) so nothing moves
// when the owner switches tabs: status · Runs on its own · Versions · Run now · Publish.
// Run now runs the latest edits (the draft) straight away; Publish makes them the version that runs on its
// own, asking the owner to approve steps that send to someone first (ApproveDialog, lib/moncafe/access).
import { useState } from "react";
import { Loader, Play } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Switch } from "@astryxdesign/core/Switch";
import { mc } from "@/lib/moncafe/client";
import { missing, sameFlow, toSteps, type FlowDefinition, type FlowView, type RunView } from "@/lib/moncafe/pieces";
import { pendingApproval } from "@/lib/moncafe/access";
import { ApproveDialog } from "./ApproveDialog";
import { Versions } from "./Versions";

export function AgentStatus({ flow, draft, saving }: { flow: FlowView; draft: FlowDefinition; saving?: boolean | null }) {
  const unpublished = !sameFlow(flow.state?.published, draft);
  return (
    <span className="flex items-center gap-2">
      {unpublished ? <Badge variant="warning" label={flow.state?.published ? "Changes not live" : "Not set up yet"} /> : flow.enabled ? <Badge variant="success" label="Running" /> : <Badge variant="neutral" label="Paused" />}
      {saving != null && <span className="text-body-sm text-(--color-text-tertiary)">{saving ? "Saving…" : "Saved"}</span>}
    </span>
  );
}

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
  const [busy, setBusy] = useState<"run" | "publish" | null>(null);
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
  const toggle = async () => {
    try {
      setFlow(await mc.saveFlow(flow.id, { enabled: !flow.enabled }));
      toast(flow.enabled ? "Paused. It won't run on its own" : "On. It runs on its own again");
    } catch (e) {
      fail(e);
    }
  };

  return (
    <>
      <span className="mr-1 flex items-center gap-2 text-body-sm text-(--color-text-secondary)">
        <Switch size="sm" label="Runs on its own" isLabelHidden value={!!flow.state?.published && flow.enabled} isDisabled={!flow.state?.published} onChange={toggle} />
        Runs on its own
      </span>
      <Versions versions={flow.state?.versions ?? []} live={flow.state?.published} draft={draft} onRestore={restore} />
      <Button
        size="sm"
        label={busy === "run" ? "Running…" : "Run now"}
        isDisabled={busy === "run"}
        tooltip={unpublished && flow.state?.published ? "Runs your latest edits now, as a test. Publish makes them the version that runs on its own" : "Runs it once now"}
        icon={busy === "run" ? <Loader className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
        onClick={run}
      />
      <Button size="sm" variant="primary" label={busy === "publish" ? "Publishing…" : "Publish"} isDisabled={!unpublished || busy === "publish" || incomplete > 0} tooltip={!unpublished ? "Everything here is live" : incomplete ? `Finish ${incomplete} step${incomplete > 1 ? "s" : ""} first` : "Make this version the one that runs on its own"} onClick={() => publish()} />
      {approving && <ApproveDialog definition={draft} steps={steps} pending={pending} busy={busy === "publish"} onApprove={() => publish(pending.map((s) => s.name))} onClose={() => setApproving(false)} />}
    </>
  );
}

"use client";
// A run paused for a file the owner sends (Auto ordering's shifts or order list, Source "Ask me for a file"):
// says so, and opens the KoreFi chat that takes the file (components/mvp3 FileAskZone).
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { useAgents } from "@/components/mvp3/AgentsProvider";
import type { RunView } from "@/lib/moncafe/pieces";
import type { AgentFileKind as FileKind } from "@/lib/moncafe/client";

const WHAT: Record<FileKind, string> = { shifts: "today's shifts", "order-list": "the order list", staff: "your staff list" };

/** The file a paused run waits for, if it waits for one. */
export function fileWaitOf(run?: RunView | null): FileKind | null {
  if (run?.status !== "paused") return null;
  const o = waitOutput(run);
  return o?.waitingFor === "file" && o.kind ? o.kind : null;
}
const waitOutput = (run: RunView) => run.steps.find((s) => s.status === "waiting")?.output as { waitingFor?: string; kind?: FileKind; app?: string } | undefined;

/**
 * After the owner starts a run (Test run, Run now): if it paused for a file, go straight to the KoreFi chat that asks
 * for it. True when it did.
 */
export function useFileChat(agentId: string) {
  const { askForFile } = useAgents();
  const router = useRouter();
  return (run: RunView) => {
    const kind = fileWaitOf(run);
    if (!kind) return false;
    askForFile({ kind, app: waitOutput(run)?.app, runUrl: `/agent?id=${encodeURIComponent(agentId)}&tab=workflow&run=${run.id}` });
    router.push("/");
    return true;
  };
}

/** A run waiting for a file the owner didn't start here (the 10 AM run): the way into the chat that takes it. */
export function FileWaitNotice({ run, kind, agentId, className }: { run: RunView; kind: FileKind; agentId: string; className?: string }) {
  const toChat = useFileChat(agentId);
  return (
    <div className={className ?? "flex max-w-[640px] items-center gap-2.5 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) py-1.5 pr-1.5 pl-4 text-body-md text-(--color-text-primary) shadow-[0_4px_16px_rgb(0_0_0/0.08)]"}>
      <Paperclip className="size-4 shrink-0 text-(--color-warning-darkest)" aria-hidden />
      <span className="min-w-0 flex-1">The run is waiting for {WHAT[kind]}. Send it in the KoreFi chat or on Telegram.</span>
      <Button
        size="sm"
        variant="primary"
        label="Send the file in chat"
        onClick={() => toChat(run)}
      />
    </div>
  );
}

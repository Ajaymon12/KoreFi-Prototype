"use client";
// Publish → "Approve and publish" (builder #9): before an agent goes live, the owner sees what it reads and
// who it reaches, and approves each step that sends to someone. Approval holds until that step changes.
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { Database, LayoutDashboard, Send } from "lucide-react";
import { accessOf, accessSummary } from "@/lib/moncafe/access";
import type { FlowDefinition, Step } from "@/lib/moncafe/pieces";
import { PieceLogo } from "./ui";

export function ApproveDialog({ definition, steps, pending, busy, onApprove, onClose }: { definition: FlowDefinition; steps: Step[]; pending: Step[]; busy: boolean; onApprove: () => void; onClose: () => void }) {
  const sum = accessSummary(definition);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Approve before it goes live</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-body-md text-(--color-text-secondary)">
          <p>This agent will reach people on its own. Check who it sends to. Approval holds until you change one of these steps.</p>
          {sum.reads.length > 0 && <Line icon={<Database className="size-4" />} label="Reads" text={sum.reads.join(", ")} />}
          {sum.updates.length > 0 && <Line icon={<LayoutDashboard className="size-4" />} label="Updates" text={sum.updates.join(", ")} />}
          <div>
            <p className="mb-2 flex items-center gap-1.5 font-medium text-(--color-text-primary)">
              <Send className="size-4" aria-hidden /> Sends — needs your approval
            </p>
            <ul className="divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
              {pending.map((s) => (
                <li key={s.name} className="flex items-start gap-2.5 px-3 py-2.5">
                  <PieceLogo piece={s.piece} size={24} />
                  <span className="min-w-0">
                    <span className="block text-(--color-text-primary)">
                      {steps.findIndex((x) => x.name === s.name) + 1}. {s.displayName}
                    </span>
                    <span className="block text-body-sm">
                      To {accessOf(s).sends}
                      {String(s.input._approve_by ?? "") ? ` · asks ${s.input._approve_by === "owner" ? "you" : String(s.input._approve_by)} each time first` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button loading={busy} onClick={onApprove}>{busy ? "Publishing…" : "Approve and publish"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Line({ icon, label, text }: { icon: React.ReactNode; label: string; text: string }) {
  return (
    <p className="flex items-start gap-1.5">
      <span className="mt-0.5 shrink-0" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="font-medium text-(--color-text-primary)">{label}: </span>
        {text}
      </span>
    </p>
  );
}

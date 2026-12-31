"use client";
// "Delete this?" and "Discard your changes?": asks once, shows what went wrong if it can't.
import { useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";

export function Ask({ title, text, keep, act, onClose, onAct }: { title: string; text: string; keep: string; act: string; onClose: () => void; onAct: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <AlertDialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost" disabled={busy}>{keep}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              setBusy(true);
              onAct().then(onClose, (err: Error) => (setError(err.message), setBusy(false)));
            }}
          >
            {act}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

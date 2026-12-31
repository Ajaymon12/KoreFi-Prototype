"use client";
import { ChevronDown, Plus } from "lucide-react";
import { useChatModel } from "@/lib/moncafe/chatModel";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

const plus = cn("grid size-8 shrink-0 place-items-center rounded-circle text-(--color-text-primary) hover:bg-(--color-neutral-lightest) aria-expanded:bg-(--color-neutral-lightest)", focusRing);

/** The message box's +: adds a file. */
export function PlusButton({ onFile }: { onFile: () => void }) {
  return (
    <button type="button" aria-label="Add a file" title="Add a file" onClick={onFile} className={plus}>
      <Plus className="size-4" strokeWidth={2} aria-hidden />
    </button>
  );
}

/** Which AI model answers (Mon' Cafe and customers), in the message box beside Send. Nothing shows where there's no choice. */
export function ModelPicker({ onDone }: { onDone: () => void }) {
  const { models, current, pick } = useChatModel();
  if (models.length < 2 || !current) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`AI model: ${current.name}`} title="Change the AI model" className={cn("inline-flex h-8 shrink-0 items-center gap-1 rounded-circle px-2.5 text-body-sm text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) hover:text-(--color-text-primary) aria-expanded:bg-(--color-neutral-lightest)", focusRing)}>
        {current.name}
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72"
        onCloseAutoFocus={(e) => {
          // Back to the message, not the button, so the owner can keep typing.
          e.preventDefault();
          onDone();
        }}
      >
        <DropdownMenuRadioGroup value={current.id} onValueChange={pick}>
          {models.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id} disabled={!!m.off} className="py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body-md text-(--color-text-primary)">{m.name}</span>
                <span className="text-body-sm text-(--color-text-secondary)">{m.off ?? m.note}</span>
              </span>
              <span className="shrink-0 self-start text-body-sm text-(--color-text-secondary)">{m.price}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

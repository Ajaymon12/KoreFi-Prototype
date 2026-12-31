"use client";
import { Paperclip, Plus, Sparkles } from "lucide-react";
import { useChatModel } from "@/lib/moncafe/chatModel";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { cn } from "@/lib/utils";
import { focusRing } from "./styles";

const plus = cn("grid size-8 shrink-0 place-items-center rounded-circle text-(--color-text-primary) hover:bg-(--color-neutral-lightest) aria-expanded:bg-(--color-neutral-lightest)", focusRing);

/** The message box's +: straight to adding a file, or a small menu where there's also an AI model to choose. */
export function PlusButton({ onFile }: { onFile: () => void }) {
  return (
    <button type="button" aria-label="Add a file" title="Add a file" onClick={onFile} className={plus}>
      <Plus className="size-4" strokeWidth={2} aria-hidden />
    </button>
  );
}

/** Mon' Cafe's +. The model is tucked in here: most people never need to change it. */
export function PlusMenu({ onFile, onDone }: { onFile: () => void; onDone: () => void }) {
  const { models, current, pick } = useChatModel();
  if (models.length < 2 || !current) return <PlusButton onFile={onFile} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Add a file or change the AI model" title="Add a file or change the AI model" className={plus}>
        <Plus className="size-4" strokeWidth={2} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-60"
        onCloseAutoFocus={(e) => {
          // Back to the message, not the button, so the owner can keep typing.
          e.preventDefault();
          onDone();
        }}
      >
        <DropdownMenuItem onSelect={onFile}>
          <Paperclip aria-hidden />
          Add a file
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sparkles aria-hidden />
            <span className="truncate">AI model: {current.name}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-72">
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
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

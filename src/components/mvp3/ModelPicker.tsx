"use client";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useChatModel } from "@/lib/moncafe/chatModel";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { focusRing } from "./styles";

/** Which AI model answers the chat: a quiet button beside Send. Desktop only; hidden when there's nothing to choose. */
export function ModelPicker({ onDone }: { onDone: () => void }) {
  const { models, current, pick } = useChatModel();
  if (models.length < 2 || !current) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Change model. Now using ${current.name}`}
        title="Change model"
        className={cn("hidden h-8 shrink-0 items-center gap-1 rounded-circle px-2.5 text-body-sm whitespace-nowrap text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) hover:text-(--color-text-primary) aria-expanded:bg-(--color-neutral-lightest) lg:inline-flex", focusRing)}
      >
        {current.name}
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-80"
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

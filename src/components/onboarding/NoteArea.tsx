"use client";
// One part of the knowledge base as a text box, one entry a line.
import { FieldShell, fieldClass } from "@/components/ui/TextField";
import type { SetupNote } from "@/lib/moncafe/setup";
import { cn } from "@/lib/utils";
import { plainField } from "./PlainPage";

export const NOTE_FIELDS: Record<SetupNote, { label: string; placeholder: string }> = {
  about: { label: "About your restaurant", placeholder: "A neighborhood cafe with coffee, breakfast and lunch. We sell in store and on DoorDash." },
  menu: { label: "Menu", placeholder: "Coffee: latte, cappuccino, cold brew\nBreakfast: avocado toast, breakfast burrito" },
  suppliers: { label: "Suppliers", placeholder: "Milk and dairy: order by 2 PM for next-morning delivery" },
  recipes: { label: "Recipes", placeholder: "Latte (12 oz): 2 espresso shots, 9 oz steamed milk" },
  howTo: { label: "How-tos and rules for staff", placeholder: "Refunds: the shift lead approves any refund over $15" },
  opening: { label: "Opening checklist, one task per line", placeholder: "Turn on the espresso machine\nCount the cash drawer" },
};

/** Grows with its text. Text read from files can be over `max`, so it says so rather than cutting it. */
export function NoteArea({ id, label, value, onChange, max, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string }) {
  const left = max - value.length;
  const about = left < 0 ? `${(-left).toLocaleString("en-US")} characters too long. Shorten it to save.` : left < max / 10 ? `${left.toLocaleString("en-US")} characters left` : undefined;
  return (
    <FieldShell id={id} label={label} hint={about} error={left < 0 ? about : undefined}>
      <textarea id={id} aria-invalid={left < 0 || undefined} aria-describedby={about ? `${id}-msg` : undefined} rows={Math.min(10, Math.max(3, value.split("\n").length + 1))} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cn(fieldClass, plainField, "field-sizing-content h-auto max-h-80 min-h-20 py-3")} />
    </FieldShell>
  );
}

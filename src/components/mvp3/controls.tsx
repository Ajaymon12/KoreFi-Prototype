"use client";
// Small pieces built from shadcn/ui (components/shadcn) that the workspace repeats: a field with its label, a
// button with a tooltip, a pick-one list. For anything else use the shadcn parts directly.
import { useId, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/shadcn/avatar";
import { Button } from "@/components/shadcn/button";
import { Checkbox } from "@/components/shadcn/checkbox";
import { Input } from "@/components/shadcn/input";
import { Label } from "@/components/shadcn/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/shadcn/select";
import { Textarea } from "@/components/shadcn/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import { cn } from "@/lib/utils";

/** A button with a tooltip. Disabled, it can still be hovered and focused, so the tooltip can say why. */
export function TipButton({ tip, disabled, onClick, className, ...props }: React.ComponentProps<typeof Button> & { tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button aria-disabled={disabled || undefined} onClick={(e) => (disabled ? e.preventDefault() : onClick?.(e))} className={cn(disabled && "opacity-50", className)} {...props} />
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{tip}</TooltipContent>
    </Tooltip>
  );
}

/** A person's initials in a circle. Decorative: their name is always written beside it. */
export function Initials({ name, size }: { name: string; size?: "sm" | "default" }) {
  const words = name.trim().split(/\s+/);
  return (
    <Avatar size={size} aria-hidden>
      <AvatarFallback>{(words[0]?.[0] ?? "") + (words.length > 1 ? words.at(-1)![0] : "")}</AvatarFallback>
    </Avatar>
  );
}

// ───────── Fields ─────────

type Shared = { label: string; hideLabel?: boolean; width?: number; className?: string };

export function Field({ id, label, hideLabel, width, className, children }: Shared & { id: string; children: React.ReactNode }) {
  return (
    <div className={cn("grid min-w-0 gap-1", className)} style={{ width }}>
      <Label htmlFor={id} className={cn("leading-5 text-muted-foreground", hideLabel && "sr-only")}>
        {label}
      </Label>
      {children}
    </div>
  );
}

type InputProps = Omit<React.ComponentProps<"input">, "value" | "onChange" | "width">;

export function TextInput({ label, hideLabel, width, className, value, onChange, ...props }: Shared & InputProps & { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field {...{ id, label, hideLabel, width, className }}>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
    </Field>
  );
}

export function TextArea({ label, hideLabel, width, className, value, onChange, ...props }: Shared & Omit<React.ComponentProps<"textarea">, "value" | "onChange"> & { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field {...{ id, label, hideLabel, width, className }}>
      <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
    </Field>
  );
}

/** A number you type. It's saved on Enter or when you leave the field, kept inside min and max; text that isn't a
 *  number goes back to the last one. Up and down arrows step it. */
export function NumberInput({ label, hideLabel, width, className, value, onChange, min = -Infinity, max = Infinity, step = 1, integer, ...props }: Shared & Omit<InputProps, "min" | "max" | "step"> & { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; integer?: boolean }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const read = (text: string) => {
    const n = text.trim() ? Number(text.replace(/,/g, "")) : NaN;
    return Number.isFinite(n) && (!integer || Number.isInteger(n)) ? n : null;
  };
  /** True when what was typed is what got saved. */
  const commit = () => {
    if (draft === null) return true;
    const n = read(draft);
    setDraft(null);
    if (n !== null && clamp(n) !== value) onChange(clamp(n));
    return n !== null && clamp(n) === n;
  };
  return (
    <Field {...{ id, label, hideLabel, width, className }}>
      <Input
        id={id}
        inputMode={integer ? "numeric" : "decimal"}
        autoComplete="off"
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          // A corrected number is shown first, rather than sent with the form unseen.
          if (e.key === "Enter" && !commit()) e.preventDefault();
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const from = (draft === null ? null : read(draft)) ?? value;
          setDraft(null);
          onChange(clamp(+(from + (e.key === "ArrowUp" ? step : -step)).toFixed(4)));
        }}
        {...props}
      />
    </Field>
  );
}

/** Pick one from a short list. Without a width it's as wide as its value. */
export function PickOne<T extends string>({ label, hideLabel, width, className, size, raised, icon: Icon, value, onChange, options }: Shared & { size?: "sm" | "default"; /** A filter over a dashboard, like the week and app chips. */ raised?: boolean; icon?: LucideIcon; value: T | undefined; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  const id = useId();
  return (
    <Field {...{ id, label, hideLabel, width, className }}>
      <Select value={value ?? ""} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} size={size} className={cn(raised ? "kf-button" : "bg-background", (width || !hideLabel) && "w-full")}>
          <span className="flex min-w-0 items-center gap-2">
            {Icon && <Icon aria-hidden />}
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="leading-5 text-muted-foreground">
        {label}
      </Label>
    </div>
  );
}

"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { TextField } from "@/components/ui/TextField";

/** A password, with a button to see what was typed. */
export function PasswordField(props: Omit<React.ComponentProps<typeof TextField>, "type" | "suffix">) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <TextField
      {...props}
      type={shown ? "text" : "password"}
      suffix={
        <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown((v) => !v)} className="grid size-8 place-items-center rounded-medium text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          <Icon aria-hidden className="size-4" />
        </button>
      }
    />
  );
}

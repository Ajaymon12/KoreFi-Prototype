"use client";
// Signing in and joining on the phone, for restaurant staff. The pages behind it (/access, /invite) do the work and
// use this look when they were opened from the phone app or a staff invite. Design: Figma "Staff" 1.2 and 1.4.

import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { KoreFiMark } from "@/components/onboarding/GlassPage";
import { css } from "./phoneParts";
import { staff } from "./staffParts";

export function PhoneAuth({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <main className={`${css.app} fixed inset-0 overflow-y-auto`} style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className={`${staff.auth} mx-auto flex max-w-[430px] flex-col items-center gap-6 px-4 pt-12 pb-10`}>
        <span className={staff.mark} aria-hidden>
          <KoreFiMark className="h-[41px]" />
        </span>
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-[28px] leading-[1.2] font-medium tracking-[-0.02em] text-balance text-[#1f1c1a]">{title}</h1>
          {detail && <p className="text-[16px] leading-[1.45] text-balance text-[#6f6f6f]">{detail}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

/** The fields, on a card. */
export const PhoneForm = ({ onSubmit, children }: { onSubmit: (e: FormEvent<HTMLFormElement>) => void; children: ReactNode }) => (
  <form noValidate onSubmit={onSubmit} className={`${css.card} !flex w-full flex-col gap-4 !p-4`}>
    {children}
  </form>
);

export function PhoneField({ label, hint, error, type, ...input }: { label: string; hint?: string; error?: string } & ComponentProps<"input">) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  const note = error || hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium">{label}</label>
      <span className="relative flex">
        <input {...input} id={id} type={shown ? "text" : type} aria-invalid={!!error} aria-describedby={note ? `${id}-note` : undefined} className={`${staff.field} ${type === "password" ? "!pr-13" : ""}`} />
        {type === "password" && (
          <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)} className="absolute top-1 right-1 grid size-11 place-items-center rounded-lg text-[#6f6f6f]">
            <Icon size={20} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </span>
      {note && <p id={`${id}-note`} role={error ? "alert" : undefined} className={`text-[14px] ${error ? "text-[#cd2b31]" : "text-[#6f6f6f]"}`}>{note}</p>}
    </div>
  );
}

export const phoneLink = "grid min-h-11 place-items-center text-[15px] font-medium text-[#b84a06]";

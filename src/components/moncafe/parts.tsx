"use client";
// Shared bits for the Mon' Cafe automation screens.
import { CircleAlert, Terminal, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePlace } from "./place";
import type { StatusView } from "@/lib/moncafe/pieces";

/** Telegram's paper plane on its blue circle (Simple Icons path, CC0), on the directory's white tile. */
export function TelegramMark({ size = 40 }: { size?: number }) {
  const inner = Math.round(size * 0.62);
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={inner} height={inner} fill="#26A5E4">
        <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
      </svg>
    </span>
  );
}

export function SendblueMark({ size = 40 }: { size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      <MessageCircle size={Math.round(size * 0.55)} fill="#0A84FF" color="#0A84FF" />
    </span>
  );
}

export function WhatsAppMark({ size = 40 }: { size?: number }) {
  const inner = Math.round(size * 0.6);
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={inner} height={inner} fill="none">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" fill="#25D366" />
        <path d="M8.9 7.4c.2 0 .5 0 .7.5l.8 1.9c.1.2 0 .4-.1.6l-.5.6c-.1.2-.2.3 0 .6.5.9 1.8 2.2 3.1 2.7.3.1.5.1.6-.1l.7-.9c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.3.4.5 0 .9-.7 1.9-1.7 2-1 .2-2.6.1-4.8-1.2-2.2-1.5-3.7-3.8-3.8-5.1 0-1.4.7-2.3 1.1-2.7.3-.2.8-.2 1.1-.2Z" fill="white" />
      </svg>
    </span>
  );
}

/** A small spreadsheet grid in Google Sheets green, on the directory's white tile (matches TelegramMark). */
export function GmailMark({ size = 40 }: { size?: number }) {
  const inner = Math.round(size * 0.58);
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 18" width={inner} height={inner * 0.75} fill="none">
        <path d="M0 2.6V16.4C0 17.3.7 18 1.6 18H5.5V8.2L0 4Z" fill="#4285F4" />
        <path d="M18.5 18h3.9c.9 0 1.6-.7 1.6-1.6V4l-5.5 4.2Z" fill="#34A853" />
        <path d="M18.5 1.8v6.4L24 4V2.4C24 .4 21.7-.7 20.1.5Z" fill="#FBBC04" />
        <path d="M5.5 8.2V1.8L12 6.7l6.5-4.9v6.4L12 13.1Z" fill="#EA4335" />
        <path d="M0 2.4V4l5.5 4.2V1.8L3.9.5C2.3-.7 0 .4 0 2.4Z" fill="#C5221F" />
      </svg>
    </span>
  );
}

export function GoogleSheetsMark({ size = 40 }: { size?: number }) {
  const inner = Math.round(size * 0.56);
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={inner} height={inner} fill="none">
        <rect x="2" y="1" width="20" height="22" rx="2" fill="#0F9D58" />
        <rect x="4.5" y="6.5" width="15" height="14.5" rx="0.75" fill="white" />
        <path d="M4.5 11h15M4.5 15.5h15M9.8 6.5v14.5M14.2 6.5v14.5" stroke="#0F9D58" strokeWidth="1.1" />
      </svg>
    </span>
  );
}

/** Shown when the engine can't run yet: what's missing and the one-time steps to fix it. */
export function SetupNotice({ status, error, className }: { status?: StatusView | null; error?: string | null; className?: string }) {
  const { customer } = usePlace();
  const missing = [
    ...(!status?.db && !error ? [status?.dbError ?? "Supabase isn't connected."] : []),
    ...(status && !status.ai ? ["AI_API_KEY isn't set (Gemini or OpenCode), so AI steps will fail."] : []),
  ];
  if (!error && !missing.length) return null;
  // A customer can't set up the server: they only need to know what went wrong.
  if (customer)
    return (
      <p role="alert" className={cn("flex items-start gap-2 rounded-large border border-(--color-border-default) bg-(--color-neutral-lightest) p-4 text-body-md", className)}>
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-(--color-text-warning)" aria-hidden />
        {error ?? "KoreFi can't run workflows right now. Try again in a few minutes."}
      </p>
    );
  return (
    <div className={cn("rounded-large border border-(--color-border-default) bg-(--color-neutral-lightest) p-4 text-body-md", className)}>
      <p className="flex items-center gap-2 font-medium text-(--color-text-primary)">
        <CircleAlert className="size-4 text-(--color-text-warning)" aria-hidden />
        Finish setting up the automation engine
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-(--color-text-secondary)">
        {error && <li>{error}</li>}
        {missing.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      <ol className="mt-3 list-decimal space-y-1 pl-6 text-(--color-text-secondary)">
        <li>
          In Supabase → SQL Editor, run <code className="rounded-small bg-(--color-background-secondary) px-1">supabase/moncafe.sql</code>.
        </li>
        <li>
          Copy <code className="rounded-small bg-(--color-background-secondary) px-1">supabase/moncafe.env.example</code> into <code className="rounded-small bg-(--color-background-secondary) px-1">.env.local</code> and fill in your keys.
        </li>
        <li>
          <Terminal className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
          Restart <code className="rounded-small bg-(--color-background-secondary) px-1">npm run dev</code>.
        </li>
      </ol>
    </div>
  );
}

export const ago = (iso: string | number) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** A scheduling app (7shifts, Homebase, …) in Integrations: a plain lettermark, not the app's own logo. */
export function SchedulingAppMark({ name, size = 40 }: { name: string; size?: number }) {
  const letters = name.replace(/[^A-Za-z0-9 ]/g, "").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) font-medium text-(--color-text-secondary)" style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}>
      {letters}
    </span>
  );
}

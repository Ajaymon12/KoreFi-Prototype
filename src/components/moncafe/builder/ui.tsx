"use client";
// Shared bits of the Mon' Cafe flow builder. It uses KoreFi's orange accent and tokens, like the rest of the app.
import { CalendarClock, Globe, Hourglass, Mail, MessageCircle, Phone, Smartphone, Sparkles, UserCheck, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { GoogleSheetsMark, TelegramMark } from "../parts";

export const AP = {
  primary: "var(--color-text-clickable)",
  primarySoft: "var(--color-brand-lightest)",
  amberBg: "#FEF3C7",
  amberBorder: "#FCD34D",
  amberText: "#92400E",
};

/** Piece logo on a white tile with a hairline border, as on Activepieces' canvas nodes. */
export function PieceLogo({ piece, size = 44 }: { piece: string; size?: number }) {
  const inner = Math.round(size * 0.5);
  if (piece === "telegram-bot") return <TelegramMark size={size} />;
  if (piece === "google-sheets") return <GoogleSheetsMark size={size} />;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-medium border border-(--color-border-default) bg-white" style={{ width: size, height: size }}>
      {piece === "korefi" ? (
        <span className="grid place-items-center rounded-small bg-(--color-primary) font-semibold text-white" style={{ width: inner, height: inner, fontSize: inner * 0.62 }}>
          K
        </span>
      ) : piece === "schedule" ? (
        <CalendarClock style={{ width: inner, height: inner, color: "#7C3AED" }} />
      ) : piece === "ai" ? (
        <Sparkles style={{ width: inner, height: inner, color: "#2563EB" }} />
      ) : piece === "http" ? (
        <Globe style={{ width: inner, height: inner, color: "#0F766E" }} />
      ) : piece === "whatsapp" ? (
        <MessageCircle style={{ width: inner, height: inner, color: "#25D366" }} />
      ) : piece === "phone" ? (
        <Phone style={{ width: inner, height: inner, color: "#DB2777" }} />
      ) : piece === "mobile-app" ? (
        <Smartphone style={{ width: inner, height: inner, color: "var(--color-primary)" }} />
      ) : piece === "approval" ? (
        <UserCheck style={{ width: inner, height: inner, color: "#B45309" }} />
      ) : piece === "wait" ? (
        <Hourglass style={{ width: inner, height: inner, color: "#64748B" }} />
      ) : piece === "gmail" ? (
        <Mail style={{ width: inner, height: inner, color: "#EA4335" }} />
      ) : piece === "scheduling" || piece === "7shifts" ? (
        <CalendarClock style={{ width: inner, height: inner, color: "#334155" }} />
      ) : (
        <Zap style={{ width: inner, height: inner }} />
      )}
    </span>
  );
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative h-5 w-9 shrink-0 rounded-circle outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      style={{ background: on ? AP.primary : "var(--color-border-darker)" }}
    >
      <span className={cn("absolute top-0.5 size-4 rounded-circle bg-white shadow-sm transition-[left]", on ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}

/** Collapsible JSON viewer for step outputs (Activepieces' "Output" panel). */
export function JsonView({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || typeof value !== "object")
    return <span className={cn("break-all", typeof value === "string" ? "text-[#047857]" : typeof value === "number" ? "text-[#1D4ED8]" : "text-(--color-text-secondary)")}>{typeof value === "string" ? `"${value}"` : String(value)}</span>;
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
  return (
    <div className={cn(depth > 0 && "border-l border-(--color-border-default) pl-3")}>
      {entries.map(([k, v]) =>
        v && typeof v === "object" ? (
          <details key={k} open={depth < 1}>
            <summary className="cursor-pointer text-(--color-text-primary)">
              {k} <span className="text-(--color-text-tertiary)">{Array.isArray(v) ? `[${v.length}]` : "{…}"}</span>
            </summary>
            <JsonView value={v} depth={depth + 1} />
          </details>
        ) : (
          <div key={k}>
            <span className="text-(--color-text-primary)">{k}</span>: <JsonView value={v} depth={depth + 1} />
          </div>
        ),
      )}
    </div>
  );
}

/**
 * A Google Sheets step standing in for an integration KoreFi will have (the POS, payroll, the delivery apps), so
 * nobody takes the sheet for the product: a tag on the canvas card, and the note in the card and the settings panel.
 */
export function StandInTag({ text }: { text: string }) {
  return <span className="inline-flex h-5 shrink-0 items-center rounded-small bg-(--color-warning-lightest) px-1.5 text-label-sm font-medium whitespace-nowrap text-(--color-text-warning)">{text}</span>;
}
export function StandInNote({ text, className }: { text: string; className?: string }) {
  return <p className={cn("rounded-medium bg-(--color-warning-lightest) px-2.5 py-2 text-body-sm text-(--color-text-primary)", className)}>{text}</p>;
}

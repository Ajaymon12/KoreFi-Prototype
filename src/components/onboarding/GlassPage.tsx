"use client";
import Image from "next/image";
import { DotField } from "@/components/onboarding/DotField";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { useTheme } from "@/components/shell/useTheme";
import { asset } from "@/lib/asset";
import { cn } from "@/lib/utils";

// The sign-in pages' frame, after Ramp's Glass: a black page (pale in the light theme), the agents' shapes as big pieces of glass drifting at its
// edges (drawn by scripts/glass-shapes.mjs), and one narrow column in the middle. Dark until
// someone picks a theme.

/** Sizes follow the window's larger side, so the shapes stay at the edges and off the column. */
const PIECES = [
  { src: "coral", className: "-top-[27vmax] left-[12vw] w-[44vmax]", turn: "14deg", seconds: 31 },
  { src: "indigo", className: "-right-[20vmax] -bottom-[18vmax] w-[58vmax]", turn: "-18deg", seconds: 37 },
  { src: "green", className: "-left-[25vmax] top-[16vh] w-[50vmax]", turn: "8deg", seconds: 41 },
  { src: "indigo", className: "-top-[20vmax] -right-[9vmax] w-[38vmax] opacity-80 hue-rotate-[-28deg]", turn: "150deg", seconds: 29 },
  { src: "coral", className: "-bottom-[31vmax] left-[19vw] w-[42vmax] opacity-90", turn: "-32deg", seconds: 34 },
];

/** Setup's: kept to the corners, since its chat fills more of the page and scrolls. */
const CORNERS = [
  { src: "green", className: "-left-[37vmax] top-[4vh] w-[50vmax]", turn: "8deg", seconds: 41 },
  { src: "coral", className: "-bottom-[33vmax] -left-[16vmax] w-[42vmax]", turn: "-32deg", seconds: 34 },
  { src: "indigo", className: "-right-[26vmax] -bottom-[24vmax] w-[58vmax]", turn: "-18deg", seconds: 37 },
  { src: "indigo", className: "-top-[22vmax] -right-[10vmax] w-[38vmax] opacity-80 hue-rotate-[-28deg]", turn: "150deg", seconds: 29 },
];

/** The page, its shapes and the top bar. `corners`: the quieter arrangement, for a page with more on it. */
export function GlassFrame({ corners, right, className, children }: { corners?: boolean; /** Top right, after the theme switch. */ right?: React.ReactNode; className?: string; children: React.ReactNode }) {
  const { resolved } = useTheme("dark");
  const light = resolved === "light";
  return (
    <div data-product="owner" className={cn(resolved, "relative isolate flex min-h-dvh flex-col bg-[#f7f5f3] text-(--color-text-primary) dark:bg-black", className)} style={{ colorScheme: resolved }}>
      {/* What shows past the edges when the page bounces on a scroll */}
      <style>{`html, body { background: ${light ? "#f7f5f3" : "#000"}; }`}</style>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {(corners ? CORNERS : PIECES).map((p, i) => (
          <div key={i} className={cn("absolute", p.className)} style={{ rotate: p.turn }}>
            <Image src={asset(`/get-started/glass-${p.src}${light ? "-light" : ""}.webp`)} alt="" width={1100} height={1100} priority unoptimized className="kf-drift h-auto w-full" style={{ animationDuration: `${p.seconds}s`, animationDelay: `${-7 * i}s` }} />
          </div>
        ))}
        {/* Dust in the light */}
        <div className="absolute inset-0 opacity-60" style={{ "--color-primary": light ? "#b0a49b" : "#d2cecb" } as React.CSSProperties}>
          <DotField />
        </div>
        {/* Keeps the column readable on narrow windows, where the shapes come closer */}
        {!corners && <div className="absolute inset-0 bg-[radial-gradient(ellipse_340px_420px_at_center,rgb(247_245_243/0.9)_45%,transparent)] dark:bg-[radial-gradient(ellipse_340px_420px_at_center,rgb(0_0_0/0.85)_45%,transparent)]" />}
      </div>
      <header className="flex shrink-0 items-center justify-between gap-4 px-6 pt-5">
        <Image src={asset("/get-started/logo.svg")} alt="KoreFi" width={84} height={20} priority unoptimized className="dark:invert" />
        <div className="flex min-w-0 items-center gap-2">
          <ThemeToggle fallback="dark" />
          {right}
        </div>
      </header>
      {children}
    </div>
  );
}

/** KoreFi's mark on its warm tile. */
export function GlassMark({ small }: { small?: boolean }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center bg-[linear-gradient(160deg,#fff4ea,#d9d2cc)]", small ? "size-8 rounded-medium shadow-[inset_0_0_6px_rgb(255_160_90/0.45)]" : "size-15 rounded-large shadow-[inset_0_0_10px_rgb(255_160_90/0.45),0_0_24px_rgb(255_150_80/0.18)]")}>
      <svg viewBox="0 0 19 20" className={cn("w-auto", small ? "h-4" : "h-8")} fill="#1c1a19">
        <path d="M18.53 0h-4.47a.15.15 0 0 0-.13.07L7.06 11.8a.15.15 0 0 0 0 .14l4.27 7.98a.15.15 0 0 0 .13.08h4.68a.15.15 0 0 0 .13-.22l-4.39-7.84a.15.15 0 0 1 0-.15L18.66.22A.15.15 0 0 0 18.53 0ZM7.7 7.52H3.46a.15.15 0 0 0-.13.08L.13 12.95a.15.15 0 0 0 .13.22h4.17a.15.15 0 0 0 .12-.07l3.28-5.35a.15.15 0 0 0-.12-.23Z" />
      </svg>
    </span>
  );
}

export const glassTitle = "text-center text-[24px] leading-8 text-balance text-[#1f1c1a] dark:text-[#e4e0dd]";

export function GlassPage({ title, description, right, children }: { title: React.ReactNode; description?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <GlassFrame right={right}>
      <main className="flex flex-1 px-5 py-10">
        <div className="m-auto flex w-full max-w-[380px] flex-col items-center">
          <GlassMark />
          <h1 className={cn(glassTitle, "mt-7")}>{title}</h1>
          {description && <p className="mt-2 text-center text-body-md text-balance text-[#6a635e] dark:text-[#a8a39f]">{description}</p>}
          <div className="mt-7 w-full">{children}</div>
        </div>
      </main>
    </GlassFrame>
  );
}

/** For fields and buttons on the glass page: tall and soft, like its own. */
export const glassField = "h-12 rounded-large border-[#ddd7d2] bg-white/90 px-4 dark:border-transparent dark:bg-[#1c1b1a]/90 dark:hover:border-[#3a3836]";
const button = "flex h-12 w-full items-center justify-center rounded-large px-4 text-body-lg outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus-primary) disabled:opacity-60";
export const glassPrimary = `${button} bg-[#1f1c1a] text-white hover:bg-[#3a3531] dark:bg-[#d6d1cd] dark:text-[#1a1817] dark:hover:bg-[#ece8e5]`;
export const glassSecondary = `${button} bg-[#e9e4e0]/90 text-[#1f1c1a] hover:bg-[#ded7d2] dark:bg-[#1c1b1a]/90 dark:text-[#d2cecb] dark:hover:bg-[#2a2827]`;
export const glassNote = "text-center text-body-sm text-balance text-[#6a635e] dark:text-[#a8a39f]";
export const glassLink = "flex h-8.5 items-center rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) px-3.5 text-body-md text-(--color-text-primary) outline-none transition-colors hover:bg-(--color-neutral-light) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)";
/** Frosted: the shapes glow through it. */
export const glassCard = "rounded-large border border-black/6 bg-white/75 backdrop-blur-2xl dark:border-white/8 dark:bg-[#161514]/75";
/** A field on a glassCard, which is already the colour fields have on the page. */
export const glassCardField = "h-12 rounded-large border-[#ddd7d2] bg-white px-4 dark:border-transparent dark:bg-white/7 dark:hover:border-white/15 dark:focus-visible:bg-white/10";
/** Added to a main or second button that sits beside or under text rather than filling a form. */
export const glassInline = "h-11 w-auto shrink-0 gap-2 px-5 text-body-md";
export const glassText = "rounded-small text-body-md text-[#6a635e] outline-none hover:text-(--color-text-primary) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus-primary) disabled:opacity-60 dark:text-[#a8a39f]";

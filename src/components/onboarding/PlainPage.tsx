"use client";
import Image from "next/image";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { useTheme } from "@/components/shell/useTheme";
import { asset } from "@/lib/asset";
import { cn } from "@/lib/utils";

// Setup's frame and parts, after the inside of Ramp's Glass: no artwork or blur once you're signed in. A warm grey
// page holds the side list, the work sits on an off-white sheet set into it, and cards are white with a thin border.
// The sign-in pages have the glass shapes (GlassPage).

/** The page and its top bar. Its child fills the rest of the window. */
export function PlainFrame({ right, children }: { /** Top right, after the theme switch. */ right?: React.ReactNode; children: React.ReactNode }) {
  const { resolved } = useTheme();
  return (
    <div data-product="owner" className={cn(resolved, "flex h-dvh flex-col bg-[#f7f5f3] text-(--color-text-primary) dark:bg-[#0f0e0d]")} style={{ colorScheme: resolved }}>
      {/* What shows past the edges when the page bounces on a scroll */}
      <style>{`html, body { background: ${resolved === "light" ? "#f7f5f3" : "#0f0e0d"}; }`}</style>
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 px-5 lg:px-6">
        <Image src={asset("/get-started/logo.svg")} alt="KoreFi" width={84} height={20} preload unoptimized className="dark:invert" />
        <div className="flex min-w-0 items-center gap-2">
          <ThemeToggle className="hidden sm:flex" />
          {right}
        </div>
      </header>
      {children}
    </div>
  );
}

const line = "border-[#e9e5e2] dark:border-white/8";
/** The sheet the work sits on. */
export const plainSheet = `rounded-large border ${line} bg-[#fcfbf9] dark:bg-[#161514]`;
export const plainCard = `rounded-large border ${line} bg-white dark:bg-[#1e1d1b]`;
export const plainField = "h-10 rounded-medium border-[#ddd7d2] bg-white shadow-none dark:border-white/12 dark:bg-white/5 dark:hover:border-white/25 dark:focus-visible:bg-white/8";
const button = "flex h-10 w-full items-center justify-center gap-2 rounded-medium px-4 text-body-md font-medium outline-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus-primary) disabled:opacity-50";
export const plainPrimary = `${button} bg-[#1f1c1a] text-white hover:bg-[#3a3531] dark:bg-[#d6d1cd] dark:text-[#1a1817] dark:hover:bg-[#ece8e5]`;
export const plainSecondary = `${button} border border-[#ddd7d2] bg-white text-(--color-text-primary) hover:bg-[#f7f5f3] dark:border-white/12 dark:bg-white/5 dark:hover:bg-white/10`;
/** Added to a button that sits beside or under text rather than filling a form. */
export const plainInline = "w-auto shrink-0";
export const plainText = "rounded-small text-body-md text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus-primary) disabled:opacity-50";

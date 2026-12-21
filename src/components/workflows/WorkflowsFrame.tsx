"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TooltipProvider } from "@/components/shadcn/tooltip";
import { Button } from "@/components/shadcn/button";
import { CUSTOMER, PlaceProvider } from "@/components/moncafe/place";
import { ThemeShell } from "@/components/shell/ThemeShell";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { asset } from "@/lib/asset";
import { useMe } from "@/lib/moncafe/client";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/overview", label: "Dashboard" },
  { href: "/workflows", label: "Workflows" },
  { href: "/welcome", label: "Setup" },
];

export function WorkflowsFrame({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const path = usePathname();
  const signOut = async () => {
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    window.location.assign("/access");
  };
  return (
    <ThemeShell workspace className="flex h-dvh flex-col overflow-clip bg-(--color-background-secondary) text-(--color-text-primary)">
      <TooltipProvider>
        <PlaceProvider value={CUSTOMER}>
          <header className="flex h-14 shrink-0 items-center gap-2 px-4 sm:gap-6">
            {/* Only the mark on a phone, so the links and Sign out fit */}
            <span className="w-5 shrink-0 overflow-hidden sm:w-auto">
              <Image src={asset("/get-started/logo.svg")} alt="KoreFi" width={84} height={20} preload unoptimized className="max-w-none dark:invert" />
            </span>
            <nav aria-label="Main" className="flex items-center gap-1">
              {LINKS.map((l) => {
                const on = path.startsWith(l.href);
                return (
                  <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined} className={cn("rounded-medium px-2 py-1.5 sm:px-2.5 text-body-md outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)", on ? "bg-(--color-neutral-lightest) font-medium text-(--color-text-primary)" : "text-(--color-text-secondary) hover:text-(--color-text-primary)")}>
                    {l.label}
                  </Link>
                );
              })}
            </nav>
            <div className="ml-auto flex min-w-0 items-center gap-3">
              {me && <span className="hidden truncate text-body-md text-(--color-text-secondary) md:block">{me.org.name}</span>}
              <ThemeToggle className="hidden sm:flex" />
              <Button variant="ghost" size="sm" onClick={() => void signOut()}>Sign out</Button>
            </div>
          </header>
          <div data-module="mvp" className="flex min-h-0 flex-1 sm:px-2 sm:pb-2">
            <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-(--color-border-default) bg-(--color-background-secondary) sm:rounded-medium sm:border">{children}</main>
          </div>
        </PlaceProvider>
      </TooltipProvider>
    </ThemeShell>
  );
}

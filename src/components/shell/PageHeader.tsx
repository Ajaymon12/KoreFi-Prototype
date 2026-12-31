"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getActiveModule } from "@/lib/nav";

// CuHomeTopBar (Figma 337:22224): page title row at the top of every page inside the shell.
// Inside a cowork module the title is prefixed by the module, tinted in its accent.
// `crumb`: the page this one sits under, before the title ("Dashboards / Payout check").
export function PageHeader({ title, actions, crumb }: { title: React.ReactNode; actions?: React.ReactNode; crumb?: { label: string; href: string } }) {
  const active = getActiveModule(usePathname());
  const { Icon } = active ?? {};
  return (
    <div className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-(--color-border-default) bg-(--color-background-secondary) py-2 pr-4 pl-3">
      <h1 className="flex min-w-0 max-w-full shrink-0 items-center gap-1.5 pl-1 text-body-md text-(--color-text-primary)">
        {active?.persona && Icon && (
          <>
            <span className="flex shrink-0 items-center gap-1.5 text-(--module-strong)">
              <Icon className="size-3.5" />
              {active.label}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-(--color-text-secondary)" />
          </>
        )}
        {crumb && (
          <>
            <Link href={crumb.href} className="shrink-0 rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary) max-sm:hidden">
              {crumb.label}
            </Link>
            <span aria-hidden className="text-(--color-text-tertiary) max-sm:hidden">/</span>
          </>
        )}
        <span className="truncate font-medium">{title}</span>
      </h1>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:justify-end sm:gap-3">{actions}</div>}
    </div>
  );
}

"use client";
// The desktop while only the stock count is open (lib/moncafe/demoLock): the sidebar with the rest locked, and what a
// locked page says. Gmail's page still opens from its own link, as the count's emails are set up there.
import { LayoutDashboard, Lock, Bot, ChartColumn, Blocks, CalendarClock, Settings, Store, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { useAccount } from "@/components/mvp3/AccountSwitcher";
import { navItemClass } from "@/components/shell/navItem";
import { NEXT, OPEN_DASHBOARD, useDemoLock } from "@/lib/moncafe/demoLock";
import { usePath } from "@/lib/mvp3/usePath";
import { cn } from "@/lib/utils";

const HREF = `/dashboard?id=${OPEN_DASHBOARD}`;
const LATER = [
  { label: "Agents", Icon: Bot },
  { label: "Schedule", Icon: CalendarClock },
  { label: "Staff", Icon: UsersRound },
  { label: "P&L", Icon: ChartColumn },
  { label: "My restaurant", Icon: Store },
  { label: "Integrations", Icon: Blocks },
  { label: "Settings", Icon: Settings },
];

export const useLocked = () => {
  const { account } = useAccount();
  return useDemoLock() && account.id === "moncafe";
};

export function LockedNav({ big = false, onFollow }: { big?: boolean; onFollow?: () => void }) {
  const size = big && "min-h-12 text-body-md";
  return (
    <div data-module="mvp" className="flex flex-col gap-1">
      <p className="px-2 pt-1 pb-2 text-body-sm text-(--color-text-secondary)">Workspace</p>
      <Link href={HREF} onClick={onFollow} aria-current="page" className={cn(navItemClass(true), size)}><LayoutDashboard aria-hidden />Stock &amp; orders</Link>
      <p className="px-2 pt-4 pb-2 text-body-sm text-(--color-text-secondary)">{NEXT}</p>
      <ul className="flex flex-col gap-1">
        {LATER.map(({ label, Icon }) => (
          <li key={label} className={cn("flex h-[30px] items-center gap-2 px-3 text-menu-md text-(--color-text-tertiary) [&>svg]:size-3.5 [&>svg]:shrink-0", size)}>
            <Icon aria-hidden />
            <span className="flex-1">{label}</span>
            <Lock aria-label="Not open yet" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shows the page only when it's open. */
export function LockedPages({ children }: { children: ReactNode }) {
  const locked = useLocked();
  return locked ? <Suspense fallback={null}><Gate>{children}</Gate></Suspense> : children;
}
function Gate({ children }: { children: ReactNode }) {
  const path = usePath();
  const q = useSearchParams();
  const router = useRouter();
  const start = path === "/" || path === "/home";
  useEffect(() => {
    if (start) router.replace(HREF);
    // By path: the welcome (Onboarding) can move "/" to "/home" at the same moment, and this has to answer that too.
  }, [start, path, router]);
  if (start) return null;
  if ((path === "/dashboard" && q.get("id") === OPEN_DASHBOARD) || (path === "/integrations" && q.get("app") === "gmail")) return children;
  return (
    <div className="grid flex-1 place-items-center p-6 text-center">
      <div className="max-w-sm space-y-2">
        <Lock aria-hidden className="mx-auto size-6 text-(--color-text-tertiary)" />
        <h1 className="text-heading-sm text-(--color-text-primary)">{NEXT}</h1>
        <p className="text-body-md text-(--color-text-secondary)">For now, KoreFi counts the stock and gets the order ready.</p>
        <Link href={HREF} className="inline-block text-body-md text-(--color-text-clickable) hover:underline">Open Stock &amp; orders</Link>
      </div>
    </div>
  );
}

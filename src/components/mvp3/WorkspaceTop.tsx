"use client";
import { CUSTOMER, PlaceProvider } from "@/components/moncafe/place";
import { TopBar } from "@/components/shell/TopBar";
import { AccountSwitcher, useAccount } from "./AccountSwitcher";
import { KoriButton } from "./Kori";
import { Mvp3MobileNav } from "./Mvp3Sidebar";

/** The workspace's top bar. A customer has one restaurant, and logging out ends their session. */
export function WorkspaceTop() {
  const { account } = useAccount();
  const signOut = async () => {
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    window.location.assign("/access");
  };
  return <TopBar menu={<Mvp3MobileNav />} assistant={false} onLogOut={account.own ? () => void signOut() : undefined} switcher={<><KoriButton /><AccountSwitcher /></>} />;
}

/** The agent screens offer a customer only the steps that work for them (moncafe/place). */
export function WorkspacePlace({ children }: { children: React.ReactNode }) {
  return useAccount().account.own ? <PlaceProvider value={CUSTOMER}>{children}</PlaceProvider> : children;
}

/** `own` for a customer's restaurant, the page itself for everyone else. */
export function ForOwn({ own, children }: { own: React.ReactNode; children: React.ReactNode }) {
  return useAccount().account.own ? own : children;
}

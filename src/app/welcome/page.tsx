"use client";
import { Button } from "@/components/ui/Button";
import { AuthCard, AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";
import { useMe } from "@/lib/moncafe/client";

// Where a customer's people land until setup (onboarding) is built: the proxy keeps them here, since the workspace still
// shows the demo's restaurants.

export default function Welcome() {
  const me = useMe();
  const signOut = async () => {
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    window.location.assign("/access");
  };
  return (
    <AuthFrame backdrop={<DotField />} right={<span />}>
      <AuthCard title={me ? `Welcome to KoreFi, ${me.name.split(" ")[0]}` : "Welcome to KoreFi"} description={me ? `Your login for ${me.org.name} is ready. Setting up your sales and delivery apps opens here soon, and we'll email you when it does.` : "Loading your account…"}>
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-body-sm text-(--color-text-secondary)">{me?.email}</span>
          <Button size="small" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </AuthCard>
    </AuthFrame>
  );
}

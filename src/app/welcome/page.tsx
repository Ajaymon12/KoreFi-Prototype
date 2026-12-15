"use client";
import { Button } from "@/components/ui/Button";
import { AuthCard, AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";
import { SalesUpload } from "@/components/onboarding/SalesUpload";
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
      <AuthCard className="max-w-[600px]" title={me ? `Welcome to KoreFi, ${me.name.split(" ")[0]}` : "Welcome to KoreFi"} description={me ? `Your login for ${me.org.name} is ready. Start with your sales: upload an export from your POS, or fill in our template.` : "Loading your account…"}>
        {me && <SalesUpload role={me.role} />}
        <div className="mt-7 flex items-center justify-between gap-3 border-t border-(--color-border-default) pt-5">
          <span className="min-w-0 truncate text-body-sm text-(--color-text-secondary)">{me?.email}</span>
          <Button size="small" onClick={() => void signOut()}>Sign out</Button>
        </div>
      </AuthCard>
    </AuthFrame>
  );
}

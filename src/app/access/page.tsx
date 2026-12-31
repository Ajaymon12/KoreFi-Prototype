"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TextField } from "@/components/ui/TextField";
import { GlassPage, glassField, glassLink, glassNote, glassPrimary, glassSecondary } from "@/components/onboarding/GlassPage";
import { PhoneAuth, PhoneField, PhoneForm, phoneLink } from "@/components/moncafe/mobile/PhoneAuth";
import { Button } from "@/components/moncafe/mobile/phoneParts";
import { PasswordField } from "@/components/onboarding/PasswordField";
import { startAtMonCafe } from "@/lib/mvp3/startAccount";

// The real sign-in, for KoreFi's team and customers (see lib/gate.ts). Separate from /login, which is the product's mock login.

export default function Access() {
  return (
    <Suspense>
      <SignIn />
    </Suspense>
  );
}

function SignIn() {
  // Sent here by the phone app: the same sign-in, in its look.
  const phone = /^\/mobile(\?|$)/.test(useSearchParams().get("next") ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // KoreFi is invite-only, so "Create account" says how to get one.
  const [joining, setJoining] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const res = await fetch("/api/access", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: f.get("email"), password: f.get("password") }),
    }).catch(() => null);
    if (res?.ok) {
      const { team } = (await res.json().catch(() => ({}))) as { team?: boolean };
      if (team === false) startAtMonCafe();
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.assign(next && next.startsWith("/") && !next.startsWith("//") && next !== "/login" ? next : "/");
      return;
    }
    setBusy(false);
    setError(res ? ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't sign in." : "Couldn't reach the server.");
  };
  if (phone)
    return (
      <PhoneAuth title="Sign in to KoreFi" detail="Use the email your manager or owner added.">
        <PhoneForm onSubmit={submit}>
          <PhoneField label="Email" name="email" type="email" autoComplete="email" />
          <PhoneField label="Password" name="password" type="password" autoComplete="current-password" error={error} />
          <Button kind="dark" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          <Link href="/forgot" className={phoneLink}>Forgot your password?</Link>
        </PhoneForm>
      </PhoneAuth>
    );
  if (joining)
    return (
      <GlassPage title="You need an invite to join" description="Ask KoreFi, or an admin at your restaurant, to invite you. You'll get a link to create your account. Already have one? Just open it." right={<button type="button" onClick={() => setJoining(false)} className={glassLink}>Sign in</button>}>
        <button type="button" onClick={() => setJoining(false)} className={glassPrimary}>Back to sign in</button>
      </GlassPage>
    );

  return (
    <GlassPage title={<>AI agents that run<br />your restaurant&apos;s back office</>} right={<button type="button" onClick={() => setJoining(true)} className={glassLink}>Create account</button>}>
      <form
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        <TextField label="Email" name="email" type="email" autoComplete="email" className={glassField} />
        <PasswordField label="Password" name="password" autoComplete="current-password" className={glassField} error={error || undefined} />
        <button type="submit" disabled={busy} className={`${glassPrimary} mt-2`}>
          {busy ? "Signing in…" : "Sign in to KoreFi"}
        </button>
        <Link href="/forgot" className={glassSecondary}>Forgot password?</Link>
        <p className={glassNote}>KoreFi is by invitation. Use the email you were invited with.</p>
      </form>
    </GlassPage>
  );
}

"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";

// The real sign-in, for KoreFi's team and customers (see lib/gate.ts). Separate from /login, which is the product's mock login.

export default function Access() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <AuthFrame backdrop={<DotField />} right={<span />}>
      <div className="w-full max-w-[455px] rounded-large border border-(--color-border-default) bg-(--color-background-secondary) px-6 py-10 sm:px-8">
        <h1 className="text-page-title text-(--color-text-primary)">Sign in to KoreFi</h1>
        <p className="mt-2 text-body-md text-(--color-text-secondary)">KoreFi is by invitation. Use the email you were invited with.</p>
        <form
          noValidate
          onSubmit={async (e) => {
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
              const next = new URLSearchParams(window.location.search).get("next");
              window.location.assign(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
              return;
            }
            setBusy(false);
            setError(res ? ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't sign in." : "Couldn't reach the server.");
          }}
          className="mt-7 flex flex-col gap-4"
        >
          <TextField label="Email" name="email" type="email" autoComplete="email" />
          <TextField label="Password" name="password" type="password" autoComplete="current-password" error={error || undefined} />
          <Button type="primary" size="medium" htmlType="submit" block className="mt-2" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          <Link href="/forgot" className="self-center text-body-md text-(--color-text-clickable) hover:underline">Forgot password?</Link>
        </form>
      </div>
    </AuthFrame>
  );
}

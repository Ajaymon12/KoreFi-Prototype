"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthCard, AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";

// "Forgot password?" from the sign-in page. What it says never depends on whether the email has a login.

export default function Forgot() {
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!email) return setError("Enter your email.");
    setBusy(true);
    setError("");
    const res = await fetch("/api/access/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) return setSent(email);
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't reach the server. Try again.");
  };
  const back = <Link href="/access" className="text-body-md text-(--color-text-clickable) hover:underline">Back to sign in</Link>;
  return (
    <AuthFrame backdrop={<DotField />} right={<span />}>
      {sent ? (
        <AuthCard title="Check your email" description={<span role="status">If {sent} has a KoreFi login, a link to choose a new password is on its way. It works for an hour. Nothing after a few minutes? Ask an admin at your restaurant to reset it.</span>}>
          {back}
        </AuthCard>
      ) : (
        <AuthCard title="Forgot your password?" description="Enter your email and we'll send you a link to choose a new one.">
          <form noValidate onSubmit={submit} className="flex flex-col gap-4">
            <TextField label="Email" name="email" type="email" autoComplete="email" error={error || undefined} />
            <Button type="primary" size="medium" htmlType="submit" block className="mt-2" disabled={busy}>
              {busy ? "Sending…" : "Send link"}
            </Button>
            {back}
          </form>
        </AuthCard>
      )}
    </AuthFrame>
  );
}

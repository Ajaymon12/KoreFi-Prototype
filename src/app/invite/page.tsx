"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { AuthCard, AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";
import { PasswordField } from "@/components/onboarding/PasswordField";

// Where an emailed link lands (lib/moncafe/server/links): accept an invite, or set a new password. The link's token is
// after the #, so it stays in the browser until this page sends it.

type Found = { kind: "join" | "reset"; email: string; name: string; org: string };

async function send<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string; status?: number }> {
  const res = await fetch("/api/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: window.location.hash.slice(1), ...body }) }).catch(() => null);
  if (!res) return { error: "Couldn't reach the server. Try again." };
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return res.ok ? { data } : { error: data.error ?? "That didn't work. Try again.", status: res.status };
}

export default function Invite() {
  const [link, setLink] = useState<Found | null>(null);
  const [bad, setBad] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void send<Found>({}).then((r) => {
      if (!alive) return;
      if (r.data) setLink(r.data);
      else setBad(r.error!);
    });
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const r = await send({ password: f.get("password"), name: f.get("name") ?? undefined });
    if (r.data) return window.location.assign("/");
    setBusy(false);
    if (r.status === 410) setBad(r.error!);
    else setError(r.error!);
  };

  return (
    <AuthFrame backdrop={<DotField />} right={<span />}>
      {bad ? (
        <AuthCard title="This link doesn't work" description={<span role="alert">{bad}</span>}>
          <div className="flex flex-col items-start gap-3 text-body-md">
            <Link href="/access" className="text-(--color-text-clickable) hover:underline">Sign in</Link>
            <Link href="/forgot" className="text-(--color-text-clickable) hover:underline">Get a new password link</Link>
          </div>
        </AuthCard>
      ) : !link ? (
        <AuthCard title="Checking your link…">
          <div aria-hidden className="h-24" />
        </AuthCard>
      ) : (
        <AuthCard title={link.kind === "join" ? `Join ${link.org} on KoreFi` : "Choose a new password"} description={link.kind === "join" ? "Choose a password to finish setting up your login." : "You'll be signed out everywhere else."}>
          <form noValidate onSubmit={submit} className="flex flex-col gap-4">
            <TextField label="Email" name="email" type="email" autoComplete="username" value={link.email} readOnly />
            {link.kind === "join" && <TextField label="Your name" name="name" autoComplete="name" defaultValue={link.name} />}
            <PasswordField label="Password" name="password" autoComplete="new-password" hint="At least 10 characters." error={error || undefined} />
            <Button type="primary" size="medium" htmlType="submit" block className="mt-2" disabled={busy}>
              {busy ? "Saving…" : link.kind === "join" ? "Accept and sign in" : "Save and sign in"}
            </Button>
          </form>
        </AuthCard>
      )}
    </AuthFrame>
  );
}

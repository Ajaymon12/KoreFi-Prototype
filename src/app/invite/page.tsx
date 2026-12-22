"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TextField } from "@/components/ui/TextField";
import { GlassPage, glassField, glassPrimary, glassSecondary } from "@/components/onboarding/GlassPage";
import { isPhone } from "@/components/moncafe/mobile/InstallGuide";
import { PhoneAuth, PhoneField, PhoneForm, phoneLink } from "@/components/moncafe/mobile/PhoneAuth";
import { Button } from "@/components/moncafe/mobile/phoneParts";
import { PasswordField } from "@/components/onboarding/PasswordField";
import { startAtMonCafe } from "@/lib/mvp3/startAccount";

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
  return (
    <Suspense>
      <OpenLink />
    </Suspense>
  );
}

function OpenLink() {
  // Staff only have the phone app, so their links open in its look. So does anyone's on a phone.
  const staff = useSearchParams().get("for") === "phone";
  const [onPhone, setOnPhone] = useState(false);
  const phone = staff || onPhone;
  const [link, setLink] = useState<Found | null>(null);
  const [bad, setBad] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void send<Found>({}).then((r) => {
      if (!alive) return;
      setOnPhone(isPhone());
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
    if (r.data) {
      if (link?.kind === "join") startAtMonCafe();
      return window.location.assign(staff ? "/mobile" : "/");
    }
    setBusy(false);
    if (r.status === 410) setBad(r.error!);
    else setError(r.error!);
  };

  const joins = link?.kind === "join";
  if (phone)
    return bad ? (
      <PhoneAuth title="This link doesn’t work" detail={<span role="alert">{bad}</span>}>
        <Link href={staff ? "/access?next=/mobile" : "/access"} className={phoneLink}>Sign in</Link>
        <Link href="/forgot" className={phoneLink}>Get a new password link</Link>
      </PhoneAuth>
    ) : !link ? (
      <PhoneAuth title="Checking your link…" />
    ) : (
      <PhoneAuth title={joins ? `Join ${link.org} on KoreFi` : "Choose a new password"} detail={joins ? "Choose a password to finish setting up your login." : "You’ll be signed out everywhere else."}>
        <PhoneForm onSubmit={submit}>
          <PhoneField label="Email" name="email" type="email" autoComplete="username" value={link.email} readOnly />
          {joins && <PhoneField label="Your name" name="name" autoComplete="name" defaultValue={link.name} />}
          <PhoneField label="Password" name="password" type="password" autoComplete="new-password" hint="At least 10 characters." error={error} />
          <Button kind="dark" type="submit" disabled={busy}>{busy ? "Saving…" : joins ? "Accept and sign in" : "Save and sign in"}</Button>
        </PhoneForm>
      </PhoneAuth>
    );
  return bad ? (
    <GlassPage title="This link doesn't work" description={<span role="alert">{bad}</span>}>
      <div className="flex flex-col gap-4">
        <Link href="/access" className={glassPrimary}>Sign in</Link>
        <Link href="/forgot" className={glassSecondary}>Get a new password link</Link>
      </div>
    </GlassPage>
  ) : !link ? (
    <GlassPage title="Checking your link…">
      <div aria-hidden className="h-24" />
    </GlassPage>
  ) : (
    <GlassPage title={link.kind === "join" ? `Join ${link.org} on KoreFi` : "Choose a new password"} description={link.kind === "join" ? "Choose a password to finish setting up your login." : "You'll be signed out everywhere else."}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <TextField label="Email" name="email" type="email" autoComplete="username" value={link.email} readOnly className={glassField} />
        {link.kind === "join" && <TextField label="Your name" name="name" autoComplete="name" defaultValue={link.name} className={glassField} />}
        <PasswordField label="Password" name="password" autoComplete="new-password" className={glassField} hint="At least 10 characters." error={error || undefined} />
        <button type="submit" disabled={busy} className={`${glassPrimary} mt-2`}>
          {busy ? "Saving…" : link.kind === "join" ? "Accept and sign in" : "Save and sign in"}
        </button>
      </form>
    </GlassPage>
  );
}

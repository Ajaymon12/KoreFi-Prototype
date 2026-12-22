"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TextField } from "@/components/ui/TextField";
import { GlassPage, glassField, glassLink, glassNote, glassPrimary } from "@/components/onboarding/GlassPage";
import { PasswordField } from "@/components/onboarding/PasswordField";
import { resumeHref, useOnboarding } from "@/lib/org/store";
import { isAdminEmail, signIn } from "@/lib/admin/session";
import { OWNER_HOME } from "@/lib/nav";

// Mock login. Someone who left setup half-way ("Save and exit") picks up where they stopped;
// everyone else lands on the dashboard. KoreFi ops (@karboncard.com) go to the admin area.

export default function Login() {
  const router = useRouter();
  const { state } = useOnboarding();
  const resuming = Boolean(state.account.email) && !state.completed;

  return (
    <GlassPage title={<>AI agents that run<br />your restaurant&apos;s back office</>} right={<Link href="/get-started" className={glassLink}>Create account</Link>} description={resuming ? "Your setup is saved. Log in to pick up where you left off." : undefined}>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const email = String(new FormData(e.currentTarget).get("email") ?? "");
          signIn(email);
          router.push(isAdminEmail(email) ? "/admin" : resuming ? resumeHref(state) : OWNER_HOME);
        }}
        className="flex flex-col gap-4"
      >
        <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={state.account.email || "priya@pivotkitchen.com"} key={state.account.email} className={glassField} />
        <PasswordField label="Password" autoComplete="current-password" className={glassField} defaultValue="password" />
        <button type="submit" className={`${glassPrimary} mt-2`}>
          {resuming ? "Log in and continue setup" : "Log in to KoreFi"}
        </button>
        <p className={glassNote}>Ops team? Log in with your @karboncard.com email to open Ops admin.</p>
      </form>
    </GlassPage>
  );
}

// Integrations → Gmail, Mon' Cafe only: the account KoreFi emails managers and vendors from. Connecting is Google's own page
// (/api/moncafe/gmail/start), which comes back here with ?connected=1 or ?problem=….
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, CircleAlert } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { mc, useMc } from "@/lib/moncafe/client";
import { allows, namesText, outletsText } from "@/lib/moncafe/people";
import { GmailMark, SetupNotice } from "./parts";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const connect = () => window.location.assign("/api/moncafe/gmail/start");

const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="mt-8 flex items-start gap-2 rounded-large border border-(--color-border-default) bg-(--color-neutral-lightest) p-4 text-body-md text-(--color-text-primary)">
    <CircleAlert className="mt-0.5 size-4 shrink-0 text-(--color-text-warning)" aria-hidden />
    <span>{children}</span>
  </p>
);

export function GmailDetail({ onBack }: { onBack: () => void }) {
  const back = useSearchParams();
  const gmail = useMc(() => mc.gmail());
  const me = useMc(() => mc.me()).data;
  const people = useMc(() => mc.people()).data;
  const [busy, setBusy] = useState<"test" | "off" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(() => (back.get("problem") ? { ok: false, text: back.get("problem")! } : back.get("connected") ? { ok: true, text: "Gmail is connected. Send a test email to check it." } : null));
  const d = gmail.data;
  const a = d?.account;
  const admin = !!me && allows(me, "admin");
  const managers = people?.filter((p) => p.role === "manager") ?? [];

  const act = async (what: "test" | "off", work: () => Promise<string>) => {
    setBusy(what);
    setSaid(null);
    try {
      setSaid({ ok: true, text: await work() });
    } catch (e) {
      setSaid({ ok: false, text: (e as Error).message });
    }
    setBusy(null);
    gmail.reload();
  };

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pt-4 pb-14 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-md">
        <button type="button" onClick={onBack} className="rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          Integrations
        </button>
        <ChevronRight className="size-3.5 text-(--color-text-tertiary)" aria-hidden />
        <span className="text-(--color-text-primary)">Gmail</span>
      </nav>

      <header className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <GmailMark size={64} />
          <h2 className="mt-4 text-page-title font-medium text-(--color-text-primary)">Gmail</h2>
          <p className="mt-1 text-body-lg text-(--color-text-secondary)">KoreFi emails managers and vendors from your own address. It can only send, never read your email.</p>
        </div>
        {admin && d?.setUp && (
          <div className="flex gap-2">
            {a && !a.ended && <Button variant="outline" loading={busy === "test"} disabled={!!busy} onClick={() => void act("test", async () => `Sent. Check the inbox of ${(await mc.testGmail()).to}.`)}>Send a test email</Button>}
            {(!a || a.ended) && <Button onClick={connect}>{a ? "Connect again" : "Connect Gmail"}</Button>}
          </div>
        )}
      </header>

      {gmail.error && <SetupNotice className="mt-8" error={gmail.error.message} />}
      {said && (said.ok ? <p role="status" className="mt-8 rounded-large border border-(--color-border-default) bg-(--color-neutral-lightest) p-4 text-body-md text-(--color-text-success)">{said.text}</p> : <Problem>{said.text}</Problem>)}
      {a?.ended && !said && <Problem>Google ended this connection, so no emails are going out. {admin ? "Connect again to fix it." : "Ask an admin to connect it again."}</Problem>}
      {!d && !gmail.error && <Skeleton className="mt-10 h-40 w-full" />}

      {d && !d.setUp && (
        <section className="mt-10 text-body-md text-(--color-text-secondary)">
          <h3 className="font-medium text-(--color-text-primary)">Google sign-in isn’t set up yet</h3>
          <p className="mt-2">KoreFi’s team does this once, in Google Cloud. Then a Connect button shows here.</p>
          <p className="mt-2">
            Redirect address for Google: <code className="break-all text-(--color-text-primary)">{d.callback}</code>
          </p>
          <p className="mt-2">Settings to add on the server: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.</p>
        </section>
      )}

      {a && (
        <section className="mt-10">
          <h3 className="text-body-md font-medium text-(--color-text-primary)">Account</h3>
          <dl className="mt-3 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default) text-body-md [&>div]:flex [&>div]:flex-wrap [&>div]:justify-between [&>div]:gap-x-4 [&>div]:px-4 [&>div]:py-3 [&_dt]:text-(--color-text-secondary)">
            <div><dt>Sends from</dt><dd>{a.email}</dd></div>
            <div><dt>Connected</dt><dd>{when(a.at)}, by {a.by}</dd></div>
            <div><dt>Last email</dt><dd className={a.last && !a.last.ok ? "text-(--color-text-danger)" : undefined}>{a.last ? `${a.last.what}, ${when(a.last.at)}. ${a.last.ok ? "Sent" : "Not sent"} to ${a.last.to.length === 1 ? a.last.to[0] : `${a.last.to.length} people`}` : "None yet"}</dd></div>
          </dl>
          {admin && <Button variant="ghost" className="mt-3" loading={busy === "off"} disabled={!!busy} onClick={() => setLeaving(true)}>Disconnect</Button>}
        </section>
      )}

      {d?.setUp && (
        <section className="mt-10 text-body-md text-(--color-text-secondary)">
          <h3 className="font-medium text-(--color-text-primary)">What gets emailed</h3>
          <p className="mt-2">When staff share a stock count, that outlet’s managers get an email with what’s low first. When a manager approves an order, the vendor gets it at the email in <Link href="/restaurant?section=vendors" className="text-(--color-text-primary) underline underline-offset-2">My restaurant, under Suppliers</Link>.</p>
          {managers.length > 0 && (
            <ul className="mt-3 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
              {managers.map((m) => (
                <li key={m.id} className="flex flex-wrap justify-between gap-x-4 px-4 py-3">
                  <span className="text-(--color-text-primary)">{m.name}, {m.email}</span>
                  <span title={namesText(m.outlets)}>{outletsText(m)}</span>
                </li>
              ))}
            </ul>
          )}
          {people && !managers.length && <p className="mt-2">Nobody is a manager yet. Add one in Settings, under Users and access.</p>}
        </section>
      )}

      {leaving && (
        <AlertDialog open onOpenChange={(v) => !v && setLeaving(false)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disconnect Gmail?</AlertDialogTitle>
              <AlertDialogDescription>Managers stop getting stock counts by email, and vendors stop getting orders. Counts and approvals still work in the phone app.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => (setLeaving(false), void act("off", async () => (await mc.disconnectGmail(), "Gmail is disconnected.")))}>Disconnect</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

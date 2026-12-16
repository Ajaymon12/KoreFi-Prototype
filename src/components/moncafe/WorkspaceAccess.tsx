"use client";
// Settings → Users and access (who can sign in, and what each can do) and Settings → Activity log (who changed what).
// Server: api/moncafe/people and api/moncafe/log. Only admins can change access; everyone can see both.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, MailPlus, MoreHorizontal, Trash2, UserPlus } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Initials, PickOne, TextInput } from "@/components/mvp3/controls";
import { Note } from "@/components/mvp3/pageParts";
import { iconButton } from "@/components/mvp3/styles";
import { mc, useMc, useMe, useTimezone } from "@/lib/moncafe/client";
import { ACCESS_ROLES, ROLE_LIST, type AccessRole, type LinkSent, type LogEntry, type PersonView } from "@/lib/moncafe/people";
import type { FlowView } from "@/lib/moncafe/pieces";
import { cn } from "@/lib/utils";
import { SetupNotice } from "./parts";
import { link, rows } from "./SectionPage";

const ROLE_OPTIONS = [...ROLE_LIST].reverse().map((r) => ({ value: r, label: ACCESS_ROLES[r].label }));

export function UsersPanel({ say }: { say: (text: string) => void }) {
  const me = useMe();
  const people = useMc(() => mc.people());
  const invites = useMc(() => mc.invites());
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<{ sent: LinkSent; lasts: string } | null>(null);
  const [removing, setRemoving] = useState<PersonView | null>(null);
  const [resetting, setResetting] = useState<PersonView | null>(null);
  const admin = me?.role === "admin";
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      if (done) say(done);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
    people.reload();
    invites.reload();
  };
  /** Emailed: say so. Not emailed: show the link to pass on. */
  const onSent = (sent: LinkSent, what: string, lasts: string) => (sent.emailed ? say(`${what} sent to ${sent.email}`) : setLink({ sent, lasts }));

  if (people.error) return <SetupNotice error={people.error.message} />;
  if (!people.data || !me) return <Skeleton className="h-40 w-full" />;
  return (
    <>
      {!me.gate && <p className="mb-4 rounded-large bg-(--color-neutral-lightest) px-4 py-3 text-body-md text-(--color-text-secondary)">Sign-in is off on this computer, so everyone here is an admin. People you invite can sign in on the shared link.</p>}
      {people.data.length > 0 ? (
        <ul className={rows}>
          {people.data.map((p) => {
            const you = p.email === me.email;
            const canChange = admin && !you && !p.fixed;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 text-body-md">
                <Initials name={p.name} />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate font-medium text-(--color-text-primary)">
                    {p.name}
                    {you && <span className="ml-1 font-normal text-(--color-text-secondary)">(you)</span>}
                  </p>
                  <p className="truncate text-body-sm text-(--color-text-secondary)">{p.email}</p>
                </div>
                {canChange ? (
                  <>
                    <PickOne label={`${p.name}'s role`} hideLabel width={128} value={p.role} onChange={(role) => void act(() => mc.setRole(p.id, role as AccessRole), `${p.name} is now ${role === "viewer" ? "a" : "an"} ${role}`)} options={ROLE_OPTIONS} />
                    <DropdownMenu>
                      <DropdownMenuTrigger aria-label={`More for ${p.name}`} className={cn(iconButton, "size-8")}>
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-46">
                        <DropdownMenuItem onSelect={() => setResetting(p)}>
                          <KeyRound aria-hidden />
                          Reset password
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setRemoving(p)}>
                          <Trash2 aria-hidden />
                          Remove access
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : (
                  <span className="text-(--color-text-secondary)" title={p.fixed ? "This login is set on the server, so it can't be changed here" : undefined}>
                    {ACCESS_ROLES[p.role].label}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        !invites.data?.length && <Note title="Nobody added yet" text="Invite someone to give them their own login." />
      )}
      {!!invites.data?.length && (
        <section aria-labelledby="open-invites" className="mt-6">
          <h3 id="open-invites" className="mb-2 text-body-sm font-medium text-(--color-text-secondary)">Invited, not signed in yet</h3>
          <ul className={rows}>
            {invites.data.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 text-body-md">
                <Initials name={i.name} />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate font-medium text-(--color-text-primary)">{i.name}</p>
                  <p className="truncate text-body-sm text-(--color-text-secondary)">
                    {i.email}, {ACCESS_ROLES[i.role].label.toLowerCase()}
                    {i.expired && ", invite expired"}
                  </p>
                </div>
                {admin && (
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label={`More for ${i.name}'s invite`} className={cn(iconButton, "size-8")}>
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-46">
                      <DropdownMenuItem onSelect={() => void act(async () => onSent(await mc.resendInvite(i.id), "Invite", "7 days"))}>
                        <MailPlus aria-hidden />
                        Send again
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void act(() => mc.cancelInvite(i.id), `${i.name}'s invite is cancelled`)}>
                        <Trash2 aria-hidden />
                        Cancel invite
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {admin && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setAdding(true)}>
          <UserPlus aria-hidden className="size-4" />
          Invite someone
        </Button>
      )}

      <dl className="mt-6 space-y-1.5 text-body-sm text-(--color-text-secondary)">
        {ROLE_OPTIONS.map((r) => (
          <div key={r.value} className="flex gap-2">
            <dt className="w-14 shrink-0 font-medium text-(--color-text-primary)">{r.label}</dt>
            <dd>{ACCESS_ROLES[r.value].can}</dd>
          </div>
        ))}
      </dl>

      {adding && (
        <AddDialog
          team={me.team}
          here={me.org.name}
          onClose={() => setAdding(false)}
          onAdded={(sent) => {
            setAdding(false);
            onSent(sent, "Invite", "7 days");
            invites.reload();
          }}
        />
      )}
      {link && <LinkDialog {...link} onClose={() => setLink(null)} />}
      {removing && (
        <AlertDialog open onOpenChange={(v) => !v && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{`Remove ${removing.name}?`}</AlertDialogTitle>
              <AlertDialogDescription>{"They're signed out and can't get back in. What they changed stays, and so does the log of it."}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  const p = removing;
                  setRemoving(null);
                  void act(() => mc.removePerson(p.id), `${p.name} no longer has access`);
                }}
              >
                Remove access
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {resetting && (
        <AlertDialog open onOpenChange={(v) => !v && setResetting(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{`Reset ${resetting.name}'s password?`}</AlertDialogTitle>
              <AlertDialogDescription>{"Their old password stops working and they're signed out. They get a link to choose a new one."}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const p = resetting;
                  setResetting(null);
                  void act(async () => onSent(await mc.resetPassword(p.id), "Password link", "an hour"));
                }}
              >
                Reset password
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}

function AddDialog({ team, here, onClose, onAdded }: { /** KoreFi's own team: may also start a new restaurant. */ team: boolean; here: string; onClose: () => void; onAdded: (sent: LinkSent) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AccessRole>("editor");
  const [where, setWhere] = useState<"here" | "new">("here");
  const [restaurant, setRestaurant] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onAdded(await (where === "new" ? mc.addCustomer({ restaurant, name, email }) : mc.addPerson({ name, email, role })));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {/* The dialog focuses its first field itself; autoFocus here would lose the way back to the button that opened it. */}
          <TextInput label="Name" value={name} onChange={setName} />
          <TextInput label="Email" type="email" value={email} onChange={setEmail} />
          {team && (
            <div>
              <PickOne
                label="What they open"
                value={where}
                onChange={setWhere}
                options={[
                  { value: "here", label: here },
                  { value: "new", label: "A new restaurant" },
                ]}
              />
              <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">{where === "here" ? `They see ${here} as it is now, with no setup.` : `They start with setup, become the admin and never see ${here}. You'll find them in KoreFi admin, under Customers.`}</p>
            </div>
          )}
          {where === "new" && <TextInput label="Restaurant" value={restaurant} onChange={setRestaurant} />}
          {where === "here" && <div>
            <PickOne label="Role" value={role} onChange={(r) => setRole(r as AccessRole)} options={ROLE_OPTIONS} />
            <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">
              {ACCESS_ROLES[role].can}
              {role !== "viewer" && " Running or publishing an agent can send real messages."}
            </p>
          </div>}
          {error && (
            <p role="alert" className="text-body-md text-(--color-text-danger)">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button loading={busy} type="submit">Send invite</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** For when the email didn't go. The link is only ever shown here: KoreFi keeps a hash of it. */
function LinkDialog({ sent, lasts, onClose }: { sent: LinkSent; lasts: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Send them this link</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 text-body-md text-(--color-text-secondary)">
          <p>{`${sent.why} Copy this link and send it to ${sent.email} yourself. It works once, for ${lasts}, and isn't shown again.`}</p>
          <p className="rounded-large bg-(--color-neutral-lightest) px-4 py-3 break-all text-(--color-text-primary)">{sent.link}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Done</Button>
            <Button onClick={() => void navigator.clipboard.writeText(sent.link).then(() => setCopied(true), () => {})}>
              {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Activity log ─────────────────────────

const agentHref = (f: FlowView) => `/agent?id=${f.state?.skillId ?? `flow:${f.id}`}`;
const SHOWN = 40;

export function LogPanel() {
  const log = useMc(() => mc.log());
  const flows = useMc(() => mc.flows());
  const tz = useTimezone();
  const [who, setWho] = useState("all");
  const [shown, setShown] = useState(SHOWN);
  const people = useMemo(() => [...new Map((log.data ?? []).map((e) => [e.by.email, e.by.name]))], [log.data]);
  if (log.error) return <SetupNotice error={log.error.message} />;
  if (!log.data) return <Skeleton className="h-60 w-full" />;
  if (!log.data.length) return <Note title="Nothing logged yet" text="Edits, copies, runs, published versions and access changes show here, with who made them." />;

  const list = log.data.filter((e) => who === "all" || e.by.email === who);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" });
  const days = list.slice(0, shown).reduce<{ day: string; items: LogEntry[] }[]>((out, e) => {
    const d = day(e.at);
    if (out.at(-1)?.day === d) out.at(-1)!.items.push(e);
    else out.push({ day: d, items: [e] });
    return out;
  }, []);
  return (
    <div className="space-y-6">
      {people.length > 1 && <PickOne label="Show changes by" hideLabel width={220} value={who} onChange={(v) => (setWho(v), setShown(SHOWN))} options={[{ value: "all", label: "Everyone" }, ...people.map(([email, name]) => ({ value: email, label: name }))]} />}
      {days.map((g) => (
        <section key={g.day} aria-label={g.day}>
          <h3 className="mb-2 text-body-sm font-medium text-(--color-text-secondary)">{g.day}</h3>
          <ul className={rows}>
            {g.items.map((e) => {
              const f = e.flowId ? flows.data?.find((x) => x.id === e.flowId) : undefined;
              return (
                <li key={e.id} className="flex items-start gap-3 px-4 py-3 text-body-md">
                  <Initials size="sm" name={e.by.name} />
                  <div className="min-w-0 flex-1">
                    <p className="text-(--color-text-primary)">
                      <span className="font-medium">{e.by.name}</span> {e.text.charAt(0).toLowerCase() + e.text.slice(1)}
                    </p>
                    {e.detail && <p className="text-body-sm break-words text-(--color-text-secondary)">{e.detail}</p>}
                    {f && (
                      <Link href={agentHref(f)} aria-label={`Open ${f.name}`} className={cn(link, "text-body-sm")}>
                        Open agent
                      </Link>
                    )}
                  </div>
                  <time dateTime={e.at} className="shrink-0 text-body-sm text-(--color-text-secondary) tabular-nums">
                    {new Date(e.at).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })}
                  </time>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {list.length > shown && <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + SHOWN)}>Show earlier</Button>}
    </div>
  );
}

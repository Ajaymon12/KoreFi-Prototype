"use client";
// Settings → Users and access (who can sign in, and what each can do) and Settings → Activity log (who changed what).
// Server: api/moncafe/people and api/moncafe/log. Only people with admin access can change it, and only an owner can change an owner.
// Design: Figma 849:13085.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, KeyRound, MailPlus, MoreHorizontal, SlidersHorizontal, Trash2, UserPlus } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/shadcn/alert-dialog";
import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Switch } from "@/components/shadcn/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/shadcn/toggle-group";
import { Initials, PickOne, TextInput } from "@/components/mvp3/controls";
import { Note } from "@/components/mvp3/pageParts";
import { iconButton } from "@/components/mvp3/styles";
import { mc, useMc, useMe, useTimezone } from "@/lib/moncafe/client";
import { accessFor, accessText, allows, mayChange, outletsText, underText, ROLE_LIST, ROLES, type Access, type LinkSent, type LogEntry, type Me, type PersonRole, type PersonView, type Role } from "@/lib/moncafe/people";
import type { FlowView } from "@/lib/moncafe/pieces";
import { cn } from "@/lib/utils";
import { SetupNotice } from "./parts";
import { link, rows } from "./SectionPage";

const GROUPS: { role: PersonRole; title: string }[] = [
  { role: "owner", title: "Owner" },
  { role: "manager", title: "Managers" },
  { role: "staff", title: "Staff" },
  { role: "viewer", title: "Choose a role" },
];

export function UsersPanel({ say }: { say: (text: string) => void }) {
  const me = useMe();
  const people = useMc(() => mc.people(), "", "people");
  const invites = useMc(() => mc.invites(), "", "invites");
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<{ sent: LinkSent; lasts: string } | null>(null);
  const [removing, setRemoving] = useState<PersonView | null>(null);
  const [changing, setChanging] = useState<PersonView | null>(null);
  const [resetting, setResetting] = useState<PersonView | null>(null);
  const admin = !!me && allows(me, "admin");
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
      {!me.gate && <p className="mb-4 rounded-large bg-(--color-neutral-lightest) px-4 py-3 text-body-md text-(--color-text-secondary)">Sign-in is off on this computer, so everyone here is an owner. People you invite can sign in on the shared link.</p>}
      {!people.data.length && !invites.data?.length && <Note title="Nobody added yet" text="Invite someone to give them their own login." />}
      <div className="space-y-6">
        {GROUPS.map(({ role, title }) => {
          const list = people.data!.filter((p) => p.role === role);
          return (
            !!list.length && (
              <section key={role} aria-labelledby={`people-${role}`}>
                <h3 id={`people-${role}`} className="mb-2 flex justify-between text-body-sm font-medium text-(--color-text-secondary)">
                  {title === "Owner" && list.length > 1 ? "Owners" : title} <span className="font-normal tabular-nums">{list.length}</span>
                </h3>
                <ul className={rows}>
                  {list.map((p) => (
                    <Person key={p.id} p={p} me={me} under={underText(p, [...people.data!, ...(invites.data ?? [])])} onChange={() => setChanging(p)} onReset={() => setResetting(p)} onRemove={() => setRemoving(p)} />
                  ))}
                </ul>
                {role === "viewer" && <p className="mt-2 text-body-sm text-(--color-text-secondary)">They could only look before. That still works until you pick their role.</p>}
              </section>
            )
          );
        })}
      </div>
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
                    {i.email}, {accessText(i).replace(/^./, (c) => c.toLowerCase())}
                    {i.expired && ", invite expired"}
                  </p>
                </div>
                {mayChange(me, i.role) && (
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

      <p className="mt-6 text-body-sm text-(--color-text-secondary)">Admins can add people and change integrations. Only owners and managers can be admins.</p>

      {adding && (
        <AddDialog
          me={me}
          onClose={() => setAdding(false)}
          onAdded={(sent) => {
            setAdding(false);
            onSent(sent, "Invite", "7 days");
            invites.reload();
          }}
        />
      )}
      {changing && (
        <ChangeDialog
          me={me}
          person={changing}
          onClose={() => setChanging(null)}
          onSaved={(name) => {
            setChanging(null);
            say(`${name}'s access is saved`);
            people.reload();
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

function Person({ p, me, under, onChange, onReset, onRemove }: { p: PersonView; me: Me; /** Their staff, or their managers. */ under: string; onChange: () => void; onReset: () => void; onRemove: () => void }) {
  const you = p.email === me.email;
  return (
    <li className="flex items-center gap-x-3 px-4 py-3.5 text-body-md">
      <Initials name={p.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-(--color-text-primary)">
          {p.name}
          {you && <span className="ml-1 font-normal text-(--color-text-secondary)">(you)</span>}
        </p>
        <p className="truncate text-body-sm text-(--color-text-secondary)">{p.role === "owner" ? p.email : `${p.email}, ${outletsText(p).replace("Every", "every")}`}</p>
        {under && <p className="text-body-sm text-(--color-text-secondary)">{under}</p>}
      </div>
      {p.admin && (
        <span className="shrink-0 text-(--color-text-secondary)" title={p.fixed ? "This login is set on the server, so it can't be changed here" : undefined}>
          Admin
        </span>
      )}
      {!you && !p.fixed && mayChange(me, p.role) && (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`More for ${p.name}`} className={cn(iconButton, "size-8")}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-46">
            <DropdownMenuItem onSelect={onChange}>
              <SlidersHorizontal aria-hidden />
              Change access
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onReset}>
              <KeyRound aria-hidden />
              Reset password
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove}>
              <Trash2 aria-hidden />
              Remove access
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** Role, outlets and admin access, for a new person or someone already here. `role` undefined: nothing picked yet. */
type Draft = Omit<Access, "role"> & { role?: Role };
function AccessFields({ me, value, onChange }: { me: Me; value: Draft; onChange: (v: Draft) => void }) {
  const known = useMc(() => mc.knowledge(), "", "knowledge");
  const people = useMc(() => mc.people());
  const invites = useMc(() => mc.invites());
  const { role, admin, outlets } = value;
  const names = known.data?.outlets.map((o) => o.name) ?? [];
  return (
    <>
      <div>
        <p id="access-role" className="mb-1.5 text-body-sm font-medium text-(--color-text-primary)">Role</p>
        <ToggleGroup type="single" variant="outline" aria-labelledby="access-role" value={role ?? ""} onValueChange={(r) => r && onChange({ ...value, role: r as Role })} className="w-full">
          {ROLE_LIST.map((r) => (
            <ToggleGroupItem key={r} value={r} disabled={!mayChange(me, r)} className="flex-1">
              {ROLES[r].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {role && <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">{ROLES[role].can}{role === "manager" && " Running or publishing an agent can send real messages."}</p>}
      </div>
      {(role === "manager" || role === "staff") && (
        <div>
          <p id="access-outlets" className="mb-1.5 text-body-sm font-medium text-(--color-text-primary)">Outlets</p>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="secondary" aria-labelledby="access-outlets access-outlets-value" className="w-full justify-between font-normal">
                <span id="access-outlets-value" className="truncate">{outlets.length || role === "manager" ? outletsText(accessFor(role, admin, outlets)) : "Choose outlets"}</span>
                <ChevronDown aria-hidden className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
              {role === "manager" && (
                <DropdownMenuCheckboxItem checked={!outlets.length} onSelect={(e) => e.preventDefault()} onCheckedChange={() => onChange({ ...value, outlets: [] })}>
                  Every outlet
                </DropdownMenuCheckboxItem>
              )}
              {names.map((n) => (
                <DropdownMenuCheckboxItem key={n} checked={outlets.includes(n)} onSelect={(e) => e.preventDefault()} onCheckedChange={(on) => onChange({ ...value, outlets: on ? [...outlets, n] : outlets.filter((o) => o !== n) })}>
                  {n}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {people.data && (role === "manager" || !!outlets.length) && <p aria-live="polite" className="mt-1.5 text-body-sm text-(--color-text-secondary)">{underText(accessFor(role, admin, outlets), [...people.data, ...(invites.data ?? [])])}</p>}
          {role === "manager" && !!outlets.length && <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">The phone app shows them only these outlets. The full workspace still shows every outlet.</p>}
        </div>
      )}
      {role === "manager" && (
        <div>
          <div className="flex items-center justify-between rounded-large border border-(--color-border-default) px-4 py-3">
            <label htmlFor="access-admin" className="text-body-md font-medium text-(--color-text-primary)">Admin access</label>
            <Switch id="access-admin" checked={admin} onCheckedChange={(on) => onChange({ ...value, admin: on })} />
          </div>
          <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">Admins can add people and change integrations. Staff can&apos;t be admins.</p>
        </div>
      )}
    </>
  );
}

function ChangeDialog({ me, person, onClose, onSaved }: { me: Me; person: PersonView; onClose: () => void; onSaved: (name: string) => void }) {
  const [draft, setDraft] = useState<Draft>({ role: person.role === "viewer" ? undefined : person.role, admin: person.admin, outlets: person.outlets });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!draft.role) return setError("Pick a role.");
    setBusy(true);
    setError(null);
    try {
      await mc.setAccess(person.id, accessFor(draft.role, draft.admin, draft.outlets));
      onSaved(person.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{person.name}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <p className="-mt-2 text-body-md text-(--color-text-secondary)">{person.email}</p>
          <AccessFields me={me} value={draft} onChange={setDraft} />
          {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button loading={busy} type="submit">Save</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddDialog({ me, onClose, onAdded }: { /** KoreFi's own team may also start a new restaurant. */ me: Me; onClose: () => void; onAdded: (sent: LinkSent) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [draft, setDraft] = useState<Draft>({ role: "manager", admin: false, outlets: [] });
  const { team } = me;
  const here = me.org.name;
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
      onAdded(await (where === "new" ? mc.addCustomer({ restaurant, name, email }) : mc.addPerson({ name, email, ...accessFor(draft.role!, draft.admin, draft.outlets) })));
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
              <p className="mt-1.5 text-body-sm text-(--color-text-secondary)">{where === "here" ? `They see ${here} as it is now, with no setup.` : `They start with setup, become the owner and never see ${here}. You'll find them in KoreFi admin, under Customers.`}</p>
            </div>
          )}
          {where === "new" && <TextInput label="Restaurant" value={restaurant} onChange={setRestaurant} />}
          {where === "here" && <AccessFields me={me} value={draft} onChange={setDraft} />}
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
  const log = useMc(() => mc.log(), "", "log");
  const flows = useMc(() => mc.flows(), "", "flows");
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

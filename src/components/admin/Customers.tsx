"use client";
// Dashboard → Customers: the real restaurants on KoreFi, unlike the sample users in the other tabs. Adding one makes its
// own empty workspace and invites its first admin; the same form invites someone to a restaurant already here. Server: api/admin/orgs, KoreFi's team only.
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { StatusBadge } from "@/components/dashboard/primitives";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { Select } from "@/components/ui/Select";
import { ACCESS_ROLES, ROLE_LIST, type AccessRole, type LinkSent, type OrgView } from "@/lib/moncafe/people";

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/orgs${path}`, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!res) throw new Error("Couldn't reach the KoreFi server.");
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? "Customers only show on the live site or with npm run dev.");
  return data;
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function Customers({ adding, onAddClose, say }: { adding: boolean; onAddClose: () => void; say: (text: string) => void }) {
  const [list, setList] = useState<OrgView[] | null>(null);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ sent: LinkSent; lasts: string } | null>(null);
  const [resetting, setResetting] = useState<{ org: OrgView; person: OrgView["people"][number] } | null>(null);
  const [inviting, setInviting] = useState<OrgView | null>(null);
  const [switching, setSwitching] = useState<OrgView | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<OrgView[]>("").then(
        (l) => (setList(l), setError("")),
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const onSent = (s: LinkSent, what = "Invite", lasts = "7 days") => {
    if (s.emailed) say(`${what} sent to ${s.email}`);
    else setSent({ sent: s, lasts });
    void load();
  };
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await fn().catch((e: Error) => say(e.message));
    setBusy(false);
    void load();
  };

  return (
    <div className="p-4 sm:px-6">
      {error ? (
        <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>
      ) : !list ? (
        <p className="text-body-md text-(--color-text-secondary)">Loading…</p>
      ) : (
        <ul className="divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
          {list.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-body-md">
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex items-center gap-2 font-medium text-(--color-text-primary)">
                  <span className="truncate">{o.name}</span>
                  {o.demo ? <StatusBadge tone="neutral">Demo</StatusBadge> : !o.active ? <StatusBadge tone="neutral">Off</StatusBadge> : null}
                </p>
                <p className="text-body-sm text-(--color-text-secondary)">
                  {o.people.length} {o.people.length === 1 ? "person" : "people"}, added {date(o.createdAt)}
                </p>
                {!o.demo &&
                  o.people.map((p) => (
                    <p key={p.id} className="mt-1 flex flex-wrap items-center gap-x-2 text-body-sm text-(--color-text-secondary)">
                      <span className="break-all">{p.name}, {p.email}</span>
                      {o.active && (
                        <button type="button" disabled={busy} onClick={() => setResetting({ org: o, person: p })} className="text-(--color-text-clickable) hover:underline disabled:opacity-50">
                          Reset password
                        </button>
                      )}
                    </p>
                  ))}
                {o.invites.map((i) => (
                  <p key={i.id} className="mt-1 flex flex-wrap items-center gap-x-2 text-body-sm text-(--color-text-secondary)">
                    <span className="break-all">{i.expired ? `${i.email}'s invite expired` : `Waiting for ${i.email} to accept`}</span>
                    {o.active && (
                      <button type="button" disabled={busy} onClick={() => void act(async () => onSent(await api<LinkSent>(`/${o.id}`, "POST", { invite: i.id })))} className="text-(--color-text-clickable) hover:underline disabled:opacity-50">
                        Send again
                      </button>
                    )}
                  </p>
                ))}
              </div>
              {!o.demo && (
                <div className="flex gap-2">
                  {o.active && <Button size="tiny" onClick={() => setInviting(o)}>Invite admin</Button>}
                  <Button size="tiny" type="text" disabled={busy} onClick={() => (o.active ? setSwitching(o) : void act(() => api(`/${o.id}`, "PATCH", { active: true })))}>
                    {o.active ? "Switch off" : "Switch on"}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && <InviteForm title="Invite someone" orgs={(list ?? []).filter((o) => o.active)} onClose={onAddClose} onSent={(s) => (onAddClose(), onSent(s))} send={({ org, ...b }) => api<LinkSent>(org ? `/${org}` : "", "POST", b)} />}
      {inviting && <InviteForm title={`Invite an admin to ${inviting.name}`} onClose={() => setInviting(null)} onSent={(s) => (setInviting(null), onSent(s))} send={(b) => api<LinkSent>(`/${inviting.id}`, "POST", b)} />}
      {switching && (
        <Modal title={`Switch off ${switching.name}?`} onClose={() => setSwitching(null)}>
          <p className="text-body-md text-(--color-text-secondary)">Its people are signed out and its agents stop. Nothing is deleted, and you can switch it on again.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="small" onClick={() => setSwitching(null)}>Cancel</Button>
            <Button
              size="small"
              type="danger"
              onClick={() => {
                const { id } = switching;
                setSwitching(null);
                void act(() => api(`/${id}`, "PATCH", { active: false }));
              }}
            >
              Switch off
            </Button>
          </div>
        </Modal>
      )}
      {resetting && (
        <Modal title={`Reset ${resetting.person.name}'s password?`} onClose={() => setResetting(null)}>
          <p className="text-body-md text-(--color-text-secondary)">Their old password stops working and they&apos;re signed out. They get a link to choose a new one.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button size="small" onClick={() => setResetting(null)}>Cancel</Button>
            <Button
              size="small"
              type="primary"
              onClick={() => {
                const { org, person } = resetting;
                setResetting(null);
                void act(async () => onSent(await api<LinkSent>(`/${org.id}`, "POST", { reset: person.id }), "Password link", "an hour"));
              }}
            >
              Reset password
            </Button>
          </div>
        </Modal>
      )}
      {sent && <LinkModal {...sent} onClose={() => setSent(null)} />}
    </div>
  );
}

type Fields = { /** The restaurant they join; empty: a new one. */ org?: string; role?: string; restaurant?: string; name: string; email: string };

function InviteForm({ title, orgs, send, onSent, onClose }: { title: string; /** Left out: the restaurant is already known. */ orgs?: OrgView[]; send: (b: Fields) => Promise<LinkSent>; onSent: (s: LinkSent) => void; onClose: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [org, setOrg] = useState("");
  const [role, setRole] = useState<AccessRole>("editor");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Fields;
    setBusy(true);
    setError("");
    try {
      onSent(await send(f));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {orgs && (
          <Select
            label="What they open"
            name="org"
            value={org}
            onChange={(e) => setOrg(e.target.value)}
            options={[{ value: "", label: "A new restaurant" }, ...orgs.map((o) => ({ value: o.id, label: o.name }))]}
            hint={org ? "They see this restaurant as it is now, with no setup." : "They start with setup, in their own empty workspace."}
          />
        )}
        {orgs && !org && <TextField label="Restaurant" name="restaurant" />}
        <TextField label="Their name" name="name" />
        <TextField label="Their email" name="email" type="email" hint={org ? undefined : "They become the restaurant's admin and can invite their team."} />
        {org && <Select label="Role" name="role" value={role} onChange={(e) => setRole(e.target.value as AccessRole)} hint={ACCESS_ROLES[role].can} options={[...ROLE_LIST].reverse().map((r) => ({ value: r, label: ACCESS_ROLES[r].label }))} />}
        {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button size="small" onClick={onClose}>Cancel</Button>
          <Button size="small" type="primary" htmlType="submit" disabled={busy}>{busy ? "Sending…" : "Send invite"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function LinkModal({ sent, lasts, onClose }: { sent: LinkSent; lasts: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Modal title="Send them this link" onClose={onClose}>
      <p className="text-body-md text-(--color-text-secondary)">{`${sent.why} Copy this link and send it to ${sent.email} yourself. It works once, for ${lasts}, and isn't shown again.`}</p>
      <p className="mt-4 rounded-medium bg-(--color-neutral-lightest) px-3 py-2.5 text-body-md break-all text-(--color-text-primary)">{sent.link}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button size="small" onClick={onClose}>Done</Button>
        <Button size="small" type="primary" iconLeft={copied ? <Check aria-hidden /> : <Copy aria-hidden />} onClick={() => void navigator.clipboard.writeText(sent.link).then(() => setCopied(true), () => {})}>
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </Modal>
  );
}

/** The browser's own dialog: it keeps focus inside, closes on Escape and gives focus back. */
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())} className="m-auto w-[calc(100%-24px)] max-w-[460px] rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-5 text-(--color-text-primary) shadow-[0_16px_48px_rgb(0_0_0/0.18)] backdrop:bg-black/30 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-subtitle-md">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="-mr-1.5 grid size-8 shrink-0 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}

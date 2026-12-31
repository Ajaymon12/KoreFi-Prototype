"use client";
// Settings for Mon' Cafe: the owner and the account, laid out like Concourse's (you, then the business). What the
// agents know about the restaurant is in My restaurant. Everything here is real: no section for what KoreFi can't do
// yet (billing). Users and access, and the activity log, are in WorkspaceAccess.
import { startTransition, useCallback, useEffect, useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Activity, Bell, Building2, CircleUserRound, History, MessageSquareText, Plus, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Switch } from "@/components/shadcn/switch";
import { Initials, PickOne, TextInput } from "@/components/mvp3/controls";
import { Segmented } from "@/components/finance/parts";
import { useAccount } from "@/components/mvp3/AccountSwitcher";
import { card, Note, StatTiles } from "@/components/mvp3/pageParts";
import { Avatar as CrewAvatar, useAvatar } from "@/components/shell/Avatar";
import { useTheme, type Theme } from "@/components/shell/useTheme";
import { Toast } from "@/components/ui/Toast";
import { user } from "@/lib/mockData";
import { reachOf } from "@/lib/moncafe/access";
import { forgetAll, mc, useMc, useMe } from "@/lib/moncafe/client";
import { PREFERENCE_MAX, type Knowledge, type Preference, type PreferenceChange } from "@/lib/moncafe/knowledge";
import { toSteps, triggerLabel, type FlowView } from "@/lib/moncafe/pieces";
import { TIMEZONES, tzOr } from "@/lib/moncafe/time";
import { cn } from "@/lib/utils";
import { SetupNotice } from "./parts";
import { ClaudePanel } from "./ClaudePanel";
import { LogPanel, UsersPanel } from "./WorkspaceAccess";
import { EditRow, heading, link, NewRow, rows, SectionPage, SettingRow } from "./SectionPage";

/** Links from before My restaurant had its own page. */
const MOVED: Record<string, string> = { restaurant: "/restaurant", outlets: "/restaurant?section=outlets", team: "/restaurant?section=team", guide: "/restaurant?section=guide", memory: "/settings?section=preferences" };

const OWNER = `${user.firstName} ${user.lastName}`;
const agentHref = (f: FlowView) => `/agent?id=${f.state?.skillId ?? `flow:${f.id}`}`;

export function AccountSettings() {
  const { account } = useAccount();
  const router = useRouter();
  const moved = MOVED[useSearchParams().get("section") ?? ""];
  useEffect(() => {
    if (moved) router.replace(moved);
  }, [moved, router]);

  const { data, error, setData } = useMc(() => mc.knowledge(), "", "knowledge");
  const [toast, setToast] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Preference | null>(null);
  const dismiss = useCallback(() => {
    setToast(null);
    setRemoved(null);
  }, []);
  const say = (text: string) => {
    setRemoved(null);
    setToast(text);
  };
  const failed = (e: unknown) => say(e instanceof Error ? e.message : String(e));
  const save = (patch: Partial<Knowledge>) =>
    mc.saveKnowledge(patch).then((k) => {
      setData(k);
      say("Saved");
    }, failed);
  const change = useCallback(async (c: PreferenceChange) => setData(await mc.changePreference(c)), [setData]);
  // Removing is one tap, so it can be undone.
  const forget = (p: Preference) =>
    void change({ forget: p.id }).then(() => {
      setRemoved(p);
      setToast("Removed");
    }, failed);
  const undo = useMemo(() => (removed ? { label: "Undo", onClick: () => void change({ restore: removed }).catch(() => setToast("That couldn't be put back.")) } : undefined), [removed, change]);

  if (moved) return null;
  const body = (content: (k: Knowledge) => React.ReactNode) => (error ? <SetupNotice error={error.message} /> : data ? content(data) : <Skeleton className="h-60 w-full" />);
  return (
    <SectionPage
      title="Settings"
      path="/settings"
      groups={[
        {
          label: "You",
          sections: [
            { id: "profile", label: "Profile", Icon: CircleUserRound, about: "Who you are in KoreFi.", content: <ProfilePanel /> },
            { id: "preferences", label: "How KoreFi answers", Icon: MessageSquareText, about: "How you like your answers. KoreFi saves these when you tell it in chat, or add one here.", content: body((k) => <PreferencesPanel data={k} change={change} forget={forget} />) },
            { id: "notifications", label: "Notifications", Icon: Bell, about: "What KoreFi sends you, and where.", content: body((k) => <NotificationsPanel data={k} save={save} />) },
            { id: "claude", label: "Claude", Icon: Sparkles, about: "Look at and edit workflows from your own Claude chat.", content: <ClaudePanel say={say} /> },
          ],
        },
        {
          label: account.name,
          sections: [
            { id: "general", label: "General", Icon: Building2, about: `How ${account.name} appears, and the clock its agents run on.`, content: body((k) => <GeneralPanel data={k} save={save} />) },
            { id: "people", label: "Users and access", Icon: Users, about: "Who can sign in, what each can do, and the managers your agents message.", content: <><UsersPanel say={say} />{body((k) => <ManagersPanel data={k} />)}</> },
            { id: "log", label: "Activity log", Icon: History, about: "Who changed what, newest first.", content: <LogPanel /> },
            { id: "activity", label: "Agent runs", Icon: Activity, about: "How much your agents ran in the last 30 days, and whether they finished.", content: <ActivityPanel /> },
          ],
        },
      ]}
    >
      <Toast message={toast} onDismiss={dismiss} action={undo} />
    </SectionPage>
  );
}

// ───────────────────────── You ─────────────────────────

function ProfilePanel() {
  const router = useRouter();
  const [avatar] = useAvatar(OWNER);
  const { theme, setTheme } = useTheme();
  // The shared demo's real login where there is one.
  const me = useMe();
  const signOut = async () => {
    // Ends the shared demo's session where there is one; /login is the way back in either way.
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    forgetAll();
    router.push("/login");
  };
  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <CrewAvatar def={avatar} className="size-12" />
        <div className="min-w-0">
          <p className="truncate text-subtitle-md font-medium text-(--color-text-primary)">{me?.gate ? me.name : OWNER}</p>
          <p className="truncate text-body-md text-(--color-text-secondary)">{me?.gate ? me.email : user.email}</p>
        </div>
      </div>
      <ul className={rows}>
        <SettingRow label="Theme" hint="On this browser.">
          <Segmented<Theme>
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[
              { key: "light", label: "Light" },
              { key: "dark", label: "Dark" },
              { key: "system", label: "System" },
            ]}
          />
        </SettingRow>
        <SettingRow label="Sign out" hint="Your agents keep running.">
          <Button variant="secondary" size="sm" onClick={() => void signOut()}>Sign out</Button>
        </SettingRow>
      </ul>
    </>
  );
}

function PreferencesPanel({ data, change, forget }: { data: Knowledge; change: (c: PreferenceChange) => Promise<void>; forget: (p: Preference) => void }) {
  const [adding, setAdding] = useState(false);
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tzOr(data.timezone), month: "short", day: "numeric" });
  const field = (value: string, set: (v: string) => void) => <TextInput label="Preference" autoFocus value={value} onChange={(v) => set(v.slice(0, PREFERENCE_MAX))} />;
  return (
    <>
      {data.preferences.length > 0 || adding ? (
        <ul className={rows}>
          {data.preferences.map((p) => (
            <EditRow<string> key={p.id} name={p.text} value={p.text} save={(text) => change({ preference: { id: p.id, text } })} onRemove={() => forget(p)} fields={field}>
              <p className="text-body-md break-words text-(--color-text-primary)">{p.text}</p>
              <p className="mt-0.5 text-body-sm text-(--color-text-secondary)">
                {p.source === "chat" ? "You said" : "You added"} · {day(p.at)}
                {p.editedAt && ` · edited ${day(p.editedAt)}`}
              </p>
            </EditRow>
          ))}
          {adding && <NewRow label="Add a preference" field={field} save={(text) => change({ preference: { text } })} onClose={() => setAdding(false)} />}
        </ul>
      ) : (
        <Note title="No preferences yet" text="Tell KoreFi in chat how you like things, for example “show amounts without cents” or “lead with net sales, not gross”." />
      )}
      {!adding && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          Add a preference
        </Button>
      )}
      <p className="mt-6 text-body-sm text-(--color-text-secondary)">
        Hours, pay, stock and recipes are in{" "}
        <Link href="/restaurant" className={link}>
          My restaurant
        </Link>
        .
      </p>
    </>
  );
}

function NotificationsPanel({ data, save }: { data: Knowledge; save: (p: Partial<Knowledge>) => Promise<void> }) {
  // Shows the new choice while it saves.
  const [alerts, setAlerts] = useOptimistic(data.alertOnFailure);
  const bots = useMc(() => mc.connections(), "", "connections");
  const flows = useMc(() => mc.flows(), "", "flows");
  const chat = bots.data?.find((c) => c.piece === "telegram-bot" && !c.meta.plays)?.meta;
  const live = (f: FlowView) => f.state?.published ?? f.definition;
  const senders = (flows.data ?? []).filter((f) => f.enabled && toSteps(live(f)).some((s) => reachOf(s)?.who.includes("you")));
  return (
    <div className="space-y-8">
      <ul className={rows}>
        <SettingRow label="Telegram" hint="Where agents message you.">
          {bots.data && <span className="truncate text-(--color-text-secondary)">{chat?.defaultChatTitle ?? (chat?.defaultChatId ? "Connected" : "Not set")}</span>}
          <Link href="/integrations?app=telegram" className={link}>
            {chat?.defaultChatId ? "Change" : "Set up"}
          </Link>
        </SettingRow>
        <SettingRow label="When an agent doesn't finish" hint="A Telegram message, at most one an hour for each agent.">
          <Switch aria-label="Tell me when an agent doesn't finish" checked={alerts} onCheckedChange={(alertOnFailure) =>
              startTransition(async () => {
                setAlerts(alertOnFailure);
                await save({ alertOnFailure });
              })
            } />
        </SettingRow>
      </ul>
      <div>
        <h3 className={heading}>Agents that message you</h3>
        {flows.error && <SetupNotice error={flows.error.message} />}
        {!flows.data && !flows.error && <Skeleton className="h-30 w-full" />}
        {flows.data &&
          (senders.length ? (
            <ul className={rows}>
              {senders.map((f) => (
                <SettingRow key={f.id} label={f.name} hint={triggerLabel(live(f))}>
                  <Link href={`${agentHref(f)}&tab=workflow`} aria-label={`Change ${f.name}`} className={link}>
                    Change
                  </Link>
                </SettingRow>
              ))}
            </ul>
          ) : (
            <Note title="None right now" text="No agent that's on sends you a message." />
          ))}
      </div>
    </div>
  );
}

// ───────────────────────── The business ─────────────────────────

function GeneralPanel({ data, save }: { data: Knowledge; save: (p: Partial<Knowledge>) => Promise<void> }) {
  const { account } = useAccount();
  return (
    <ul className={rows}>
      <SettingRow label="Restaurant">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small local logo */}
        {account.logo && <img src={account.logo} alt="" className="size-8 rounded-medium" />}
        {account.name}
      </SettingRow>
      <SettingRow label="Time zone" hint="“8 AM” on an agent's schedule is 8 AM here.">
        {/* Saves on pick */}
        <PickOne label="Time zone" hideLabel width={240} value={tzOr(data.timezone)} onChange={(timezone) => void save({ timezone })} options={TIMEZONES.map((t) => ({ value: t.value, label: t.label }))} />
      </SettingRow>
    </ul>
  );
}

function ManagersPanel({ data }: { data: Knowledge }) {
  const bots = useMc(() => mc.connections(), "", "connections");
  const chats = bots.data?.find((c) => c.piece === "telegram-bot" && !c.meta.plays)?.meta.managerChats;
  const people = data.managers.map((m) => {
      const n = data.outlets.filter((o) => o.managerId === m.id).length;
      return { id: m.id, name: m.name, role: `Manager, ${n} ${n === 1 ? "outlet" : "outlets"}`, can: "Approves schedules, cover and orders by message.", reach: !bots.data ? "" : chats?.[m.id] ? `Telegram: ${chats[m.id].title}` : "No Telegram chat yet, so messages come to you" };
    });
  return (
    <div className="mt-10">
      <h3 className={heading}>Managers your agents message</h3>
      <p className="mb-3 text-body-md text-(--color-text-secondary)">They answer by message and don&apos;t need a login.</p>
      <ul className={rows}>
        {people.map((p) => (
          <li key={p.id} className="flex items-start gap-3 px-4 py-3.5 text-body-md">
            <Initials name={p.name} />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-(--color-text-primary)">
                {p.name} <span className="ml-1 font-normal text-(--color-text-secondary)">{p.role}</span>
              </p>
              <p className="text-(--color-text-secondary)">{p.can}</p>
              {p.reach && <p className="truncate text-body-sm text-(--color-text-secondary)">{p.reach}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-body-sm text-(--color-text-secondary)">
        Change managers in{" "}
        <Link href="/restaurant?section=team" className={link}>
          Team and shifts
        </Link>
        , and their chats in{" "}
        <Link href="/integrations?app=telegram" className={link}>
          Telegram
        </Link>
        .
      </p>
    </div>
  );
}

const DAYS = 30;

function ActivityPanel() {
  const flows = useMc(() => mc.flows(), "", "flows");
  const runs = useMc(() => mc.activity(DAYS), "", `activity:${DAYS}`);
  const error = flows.error ?? runs.error;
  if (error) return <SetupNotice error={error.message} />;
  if (!flows.data || !runs.data) return <Skeleton className="h-60 w-full" />;
  const { runs: list, more } = runs.data;
  if (!list.length) return <Note title="No runs yet" text="Each time an agent runs, it's counted here." />;
  const count = (status: string, l = list) => l.filter((r) => r.status === status).length;
  const agents = flows.data
    .map((f) => ({ f, l: list.filter((r) => r.flow_id === f.id) }))
    .filter((a) => a.l.length)
    .sort((a, b) => b.l.length - a.l.length);
  const going = count("paused") + count("running");
  return (
    <div className="space-y-8">
      <StatTiles
        caption={more ? `The latest ${list.length.toLocaleString("en-US")} runs` : undefined}
        stats={[
          { label: "Runs", value: list.length.toLocaleString("en-US"), sub: `${agents.length} ${agents.length === 1 ? "agent" : "agents"}` },
          { label: "Finished", value: count("succeeded").toLocaleString("en-US"), sub: going ? `${going} still going or waiting` : "None waiting" },
          { label: "Didn't finish", value: count("failed").toLocaleString("en-US"), sub: "Open an agent to see why", tone: count("failed") ? "danger" : undefined },
        ]}
      />
      <div className={cn(card, "overflow-x-auto")}>
        <table className="w-full text-body-md">
          <thead>
            <tr className="border-b border-(--color-border-default) text-left text-body-sm text-(--color-text-secondary)">
              <th scope="col" className="px-4 py-2.5 font-normal">
                Agent
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-normal">
                Runs
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-normal whitespace-nowrap">
                Didn&apos;t finish
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-(--color-border-default)">
            {agents.map(({ f, l }) => (
              <tr key={f.id}>
                <td className="px-4 py-3">
                  <Link href={`${agentHref(f)}&tab=runs`} className="text-(--color-text-primary) underline-offset-2 hover:underline">
                    {f.name}
                  </Link>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{l.length.toLocaleString("en-US")}</td>
                <td className={cn("px-4 py-3 text-right tabular-nums", count("failed", l) && "text-(--color-text-danger)")}>{count("failed", l).toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

"use client";
// Integrations → Telegram, Mon' Cafe only. A real connection, unlike the directory's other (simulated) apps:
//  1. Create a bot with @BotFather and paste its token → the server checks it with Telegram (getMe) and saves it
//     in Supabase. The token never comes back to the browser.
//  2. Message the bot, then "Find my chat" → pick the chat automations send to by default.
//  3. Send a test message.
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, ChevronRight, RefreshCw, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { Toast } from "@/components/ui/Toast";
import { mc, useMc } from "@/lib/moncafe/client";
import { DEMO_STAFF } from "@/lib/moncafe/demoStaff";
import type { ConnectionView } from "@/lib/moncafe/pieces";
import { SetupNotice, TelegramMark, ago } from "./parts";

type Chat = { id: string; title: string; type: string; at: number };

export function TelegramDetail({ onBack }: { onBack: () => void }) {
  const status = useMc(() => mc.status(), "", "status");
  const conns = useMc(() => mc.connections(), "", "connections");
  const bot = conns.data?.find((c) => c.piece === "telegram-bot") ?? null;
  const [toast, setToast] = useState<string | null>(null);
  const ready = status.data?.db && !conns.error;

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pt-4 pb-14 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-md">
        <button type="button" onClick={onBack} className="rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          Integrations
        </button>
        <ChevronRight className="size-3.5 text-(--color-text-tertiary)" aria-hidden />
        <span className="text-(--color-text-primary)">Telegram</span>
      </nav>

      <header className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <TelegramMark size={64} />
          <h2 className="mt-4 text-page-title font-medium text-(--color-text-primary)">Telegram</h2>
          <p className="mt-1 text-body-lg text-(--color-text-secondary)">Get your automations&apos; results in Telegram, and ask questions by messaging your bot.</p>
        </div>
        {bot && (
          <span className="inline-flex items-center gap-1.5 text-body-md text-(--color-text-success)">
            <span className="size-1.5 rounded-circle bg-(--color-success-default)" />
            Connected as {bot.name}
          </span>
        )}
      </header>

      {!status.loading && !ready && <SetupNotice className="mt-8" status={status.data} error={status.error?.message ?? conns.error?.message} />}

      {ready && !conns.loading && (bot ? <><Connected bot={bot} onChange={conns.reload} onToast={setToast} /><DemoStaff bot={bot} staff={conns.data?.filter((c) => c.piece === "telegram-staff") ?? []} onChange={conns.reload} onToast={setToast} /></> : <Connect onDone={(c) => (conns.setData([c]), setToast(`${c.name} is connected`))} />)}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function StepNo({ n, done }: { n: number; done?: boolean }) {
  return <span className={cn("grid size-6 shrink-0 place-items-center rounded-circle text-body-sm font-medium", done ? "bg-(--color-success-default) text-white" : "bg-(--color-neutral-light) text-(--color-text-primary)")}>{done ? <Check className="size-3.5" aria-hidden /> : n}</span>;
}

function Connect({ onDone }: { onDone: (c: ConnectionView) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await mc.connectTelegram(token));
      setToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-10 space-y-6">
      <div className="flex gap-3">
        <StepNo n={1} />
        <div className="text-body-md text-(--color-text-secondary)">
          <p className="font-medium text-(--color-text-primary)">Create a bot</p>
          <p className="mt-1">
            In Telegram, open{" "}
            <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-(--color-text-clickable) hover:underline">
              @BotFather <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
            , send <code className="rounded-small bg-(--color-neutral-lightest) px-1">/newbot</code>, and give it a name (e.g. “Mon Cafe KoreFi”). BotFather replies with a token.
          </p>
        </div>
      </div>
      <form onSubmit={submit} className="flex gap-3">
        <StepNo n={2} />
        <div className="min-w-0 flex-1">
          <TextField label="Bot token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" autoComplete="off" spellCheck={false} error={error ?? undefined} hint="Stored in your Supabase. KoreFi checks it with Telegram before saving." />
          <Button htmlType="submit" type="primary" size="small" className="mt-3" loading={busy} disabled={!token.trim()}>
            Connect
          </Button>
        </div>
      </form>
    </section>
  );
}

function Connected({ bot, onChange, onToast }: { bot: ConnectionView; onChange: () => void; onToast: (m: string) => void }) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [busy, setBusy] = useState<"find" | "test" | "save" | "off" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handle = bot.meta.username ?? bot.name.replace(/^@/, "");
  const act = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const find = () => act("find", async () => setChats(await mc.findChats(bot.id)));
  const pick = (c: Chat) =>
    act("save", async () => {
      await mc.setDefaultChat(bot.id, c.id, c.title);
      onChange();
      onToast(`Automations will message ${c.title}`);
    });
  const test = () =>
    act("test", async () => {
      await mc.testMessage(bot.id);
      onToast("Test message sent. Check Telegram");
    });
  const off = () =>
    act("off", async () => {
      await mc.disconnect(bot.id);
      onChange();
      onToast("Telegram is disconnected");
    });

  return (
    <section className="mt-10 space-y-6">
      <div className="flex gap-3">
        <StepNo n={1} done />
        <p className="text-body-md text-(--color-text-secondary)">
          <span className="font-medium text-(--color-text-primary)">Bot connected:</span>{" "}
          <a href={`https://t.me/${handle}`} target="_blank" rel="noreferrer" className="text-(--color-text-clickable) hover:underline">
            @{handle}
          </a>
        </p>
      </div>

      <div className="flex gap-3">
        <StepNo n={2} done={!!bot.meta.defaultChatId} />
        <div className="min-w-0 flex-1 text-body-md text-(--color-text-secondary)">
          <p className="font-medium text-(--color-text-primary)">Choose where messages go</p>
          {bot.meta.defaultChatId ? (
            <p className="mt-1">
              Sending to <span className="font-medium text-(--color-text-primary)">{bot.meta.defaultChatTitle}</span>.{" "}
              <button type="button" onClick={find} className="text-(--color-text-clickable) hover:underline">
                Change
              </button>
            </p>
          ) : (
            <p className="mt-1">
              Open{" "}
              <a href={`https://t.me/${handle}`} target="_blank" rel="noreferrer" className="text-(--color-text-clickable) hover:underline">
                @{handle}
              </a>{" "}
              and send it any message (or add it to a group and say hi), then find the chat here.
            </p>
          )}
          {(!bot.meta.defaultChatId || chats) && (
            <div className="mt-3">
              <Button size="small" icon={<RefreshCw aria-hidden />} loading={busy === "find"} onClick={find}>
                Find my chat
              </Button>
              {chats && (
                <ul className="mt-3 divide-y divide-(--color-border-default) overflow-hidden rounded-large border border-(--color-border-default)">
                  {chats.length ? (
                    chats.map((c) => (
                      <li key={c.id}>
                        <button type="button" disabled={busy !== null} onClick={() => pick(c)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-(--color-neutral-lightest)">
                          <span>
                            <span className="block text-(--color-text-primary)">{c.title}</span>
                            <span className="block text-body-sm">
                              {c.type} · {ago(c.at)}
                            </span>
                          </span>
                          {bot.meta.defaultChatId === c.id ? <Check className="size-4 text-(--color-text-success)" aria-hidden /> : <span className="text-body-sm text-(--color-text-clickable)">Use this chat</span>}
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="px-4 py-3">No messages yet. Message @{handle}, wait a few seconds, then try again.</li>
                  )}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        <StepNo n={3} />
        <div className="text-body-md text-(--color-text-secondary)">
          <p className="font-medium text-(--color-text-primary)">Send a test message</p>
          <Button size="small" className="mt-2" icon={<Send aria-hidden />} loading={busy === "test"} disabled={!bot.meta.defaultChatId} onClick={test}>
            Send test
          </Button>
        </div>
      </div>

      {error && <p className="rounded-large bg-(--color-danger-lightest) px-4 py-3 text-body-md text-(--color-text-danger)">{error}</p>}

      <div className="border-t border-(--color-border-default) pt-6">
        <p className="text-body-md text-(--color-text-secondary)">
          Next: your agents send to this chat. See <Link href="/agents" className="text-(--color-text-clickable) hover:underline">Agents</Link>.
        </p>
        <Button type="danger" size="small" className="mt-4" loading={busy === "off"} onClick={off}>
          Disconnect
        </Button>
      </div>
    </section>
  );
}

/** Bots that play staff in the schedule demo (lib/moncafe/server/cover), and where the Schedule agent's messages go. */
function DemoStaff({ bot, staff, onChange, onToast }: { bot: ConnectionView; staff: ConnectionView[]; onChange: () => void; onToast: (m: string) => void }) {
  const knowledge = useMc(() => mc.knowledge(), "", "knowledge");
  const save = async (fn: () => Promise<unknown>, done: string) => {
    await fn();
    onChange();
    onToast(done);
  };
  return (
    <section aria-labelledby="demo-staff" className="mt-10 border-t border-(--color-border-default) pt-8">
      <h3 id="demo-staff" className="text-subtitle-md font-medium text-(--color-text-primary)">
        Test staff
      </h3>
      <p className="mt-1 text-body-md text-(--color-text-secondary)">Bots that reply to the Schedule agent.</p>
      <ul className="mt-4 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
        {DEMO_STAFF.map((d) => (
          <StaffBot key={d.id} who={d} connected={staff.find((c) => c.meta.plays === d.id)} onChange={onChange} onToast={onToast} />
        ))}
      </ul>

      <h3 className="mt-8 text-subtitle-md font-medium text-(--color-text-primary)">Schedule groups</h3>
      <p className="mt-1 text-body-md text-(--color-text-secondary)">In each group, make {bot.name} an admin so it can read messages.</p>
      <ul className="mt-4 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
        <GroupRow bot={bot} label="Staff" hint="Invites and replies. Add the staff bots to it." chat={bot.meta.staffChatTitle} onPick={(c) => save(() => mc.setStaffChat(bot.id, c.id, c.title), `Staff are invited in ${c.title}`)} />
        {knowledge.data?.managers.map((m) => (
          <GroupRow
            key={m.id}
            bot={bot}
            label={m.name}
            hint="Messages about their outlets. Without a group, they go to your chat."
            chat={bot.meta.managerChats?.[m.id]?.title}
            onPick={(c) => save(() => mc.setManagerChat(bot.id, m.id, { id: c.id, title: c.title }), `${m.name} gets messages in ${c.title}`)}
            onClear={() => save(() => mc.setManagerChat(bot.id, m.id), `${m.name}'s messages go to your chat`)}
          />
        ))}
      </ul>
    </section>
  );
}

function GroupRow({ bot, label, hint, chat, onPick, onClear }: { bot: ConnectionView; label: string; hint: string; chat?: string; onPick: (c: Chat) => Promise<void>; onClear?: () => Promise<void> }) {
  const [groups, setGroups] = useState<Chat[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Groups already used for something else are left out.
  const used = [bot.meta.defaultChatId, bot.meta.staffChatId, ...Object.values(bot.meta.managerChats ?? {}).map((c) => c.id)];
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="px-4 py-3.5 text-body-md">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <p className="font-medium text-(--color-text-primary)">{label}</p>
          <p className="text-(--color-text-secondary)">{hint}</p>
        </div>
        <div className="flex items-center gap-3">
          {chat && <span className="text-(--color-text-success)">{chat}</span>}
          {chat && onClear && (
            <Button size="small" disabled={busy} onClick={() => act(onClear)}>
              Remove
            </Button>
          )}
          <Button size="small" loading={busy} onClick={() => act(async () => setGroups((await mc.findChats(bot.id)).filter((c) => c.type.endsWith("group") && !used.includes(c.id))))}>
            {chat ? "Change" : "Find group"}
          </Button>
        </div>
      </div>
      {groups && (
        <ul className="mt-3 divide-y divide-(--color-border-default) overflow-hidden rounded-medium border border-(--color-border-default)">
          {groups.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await onPick(c);
                    setGroups(null);
                  })
                }
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-(--color-neutral-lightest)"
              >
                <span className="text-(--color-text-primary)">{c.title}</span>
                <span className="text-body-sm text-(--color-text-clickable)">Use this group</span>
              </button>
            </li>
          ))}
          {!groups.length && (
            <li className="px-4 py-3 text-(--color-text-secondary)">
              No new groups found. In the group, send <code className="rounded-small bg-(--color-neutral-lightest) px-1">/start{bot.name}</code>, wait a few seconds, then try again.
            </li>
          )}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-body-sm text-(--color-text-danger)">
          {error}
        </p>
      )}
    </li>
  );
}

function StaffBot({ who, connected, onChange, onToast }: { who: (typeof DEMO_STAFF)[number]; connected?: ConnectionView; onChange: () => void; onToast: (m: string) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      const done = await fn();
      onChange();
      onToast(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const first = who.name.split(" ")[0];
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-4 py-3.5">
      <div className="text-body-md">
        <p className="font-medium text-(--color-text-primary)">{who.name}</p>
        <p className="text-(--color-text-secondary)">{who.does}</p>
      </div>
      {connected ? (
        <div className="flex items-center gap-3 text-body-md">
          <span className="text-(--color-text-success)">{connected.name}</span>
          <Button size="small" loading={busy} onClick={() => act(async () => (await mc.disconnect(connected.id), `${first}'s bot is removed`))}>
            Remove
          </Button>
        </div>
      ) : (
        <form
          className="flex w-full items-end gap-2 sm:w-[380px]"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const c = await mc.connectStaff(token, who.id);
              setToken("");
              return `${c.name} plays ${first}`;
            });
          }}
        >
          <div className="min-w-0 flex-1">
            <TextField label={`${first}'s bot token`} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <Button htmlType="submit" size="medium" loading={busy} disabled={!token.trim()}>
            Connect
          </Button>
        </form>
      )}
      {error && <p role="alert" className="w-full text-body-sm text-(--color-text-danger)">{error}</p>}
    </li>
  );
}

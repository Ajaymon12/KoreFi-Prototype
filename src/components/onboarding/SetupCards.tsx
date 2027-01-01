"use client";
// The cards in a new restaurant's setup (Setup): where KoreFi messages the owner, checking what
// was found, and the rest of the knowledge base.
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, X } from "lucide-react";
import { SendblueMark, TelegramMark } from "@/components/moncafe/parts";
import { Select } from "@/components/ui/Select";
import { TextField } from "@/components/ui/TextField";
import { mc } from "@/lib/moncafe/client";
import { FIELD_MAX, noteMax } from "@/lib/moncafe/knowledge";
import type { Me } from "@/lib/moncafe/people";
import { canMessage, OUTLETS_MAX, SETUP_NOTES, type SetupAnswer, type SetupNote, type SetupOutlet, type SetupView } from "@/lib/moncafe/setup";
import { TIMEZONES } from "@/lib/moncafe/time";
import { cn } from "@/lib/utils";
import { allows } from "@/lib/moncafe/people";
import { MenuEditor } from "./MenuEditor";
import { NoteArea, NOTE_FIELDS } from "./NoteArea";
import { plainCard as card, plainField, plainInline, plainPrimary, plainSecondary, plainText } from "./PlainPage";

export type CardProps = { view: SetupView; me: Me; busy: boolean; answer: (a: SetupAnswer) => void };

/** Something KoreFi has really done. */
export const Done = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-start gap-2 text-(--color-text-secondary)">
    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-(--color-success-default)" />
    <span className="min-w-0 break-words">{children}</span>
  </p>
);

const Problem = ({ children }: { children: string }) => children && <p role="alert" className="text-(--color-text-danger)">{children}</p>;
const textLink = "inline-flex items-center gap-0.5 text-(--color-text-clickable) hover:underline";

// ───────────────────────── Messages ─────────────────────────

const WAYS = [
  { id: "telegram", name: "Telegram", about: "Free", Mark: TelegramMark },
  { id: "sendblue", name: "Sendblue", about: "iMessage and SMS, with your own account", Mark: SendblueMark },
] as const;
type Way = (typeof WAYS)[number]["id"];

export function MessagesCard({ view, me, busy, answer, refresh }: CardProps & { refresh: () => Promise<void> }) {
  const m = view.messaging;
  const [way, setWay] = useState<Way>(m.sendblue && !m.telegram ? "sendblue" : "telegram");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const act = async (fn: () => Promise<unknown>) => {
    if (working) return;
    setWorking(true);
    setError("");
    await fn().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // Also after a problem: the chat may be saved even if its test message wasn't sent.
    await refresh();
    setWorking(false);
  };
  const skip = (
    <button type="button" disabled={busy || working} onClick={() => answer({ step: "messages", skip: true })} className={cn(plainText, "self-center")}>{view.done.includes("messages") ? "Not now" : "Skip for now"}</button>
  );
  if (!allows(me, "admin") && !canMessage(m))
    return (
      <div className={cn(card, "flex w-full flex-col gap-4 p-4 sm:p-5")}>
        <p>Only an owner or admin of {view.name} can connect this. You can skip it, and they can connect it later.</p>
        {skip}
      </div>
    );
  const ready = { telegram: !!m.telegram?.chat, sendblue: !!m.sendblue };
  return (
    <div className={cn(card, "flex w-full flex-col gap-5 p-4 sm:p-5")}>
      {allows(me, "admin") && (
        <>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">How KoreFi messages you</legend>
            {WAYS.map(({ id, name, about, Mark }) => (
              <label key={id} className={cn("flex cursor-pointer items-center gap-3 rounded-large border p-3 has-focus-visible:outline-2 has-focus-visible:outline-(--color-focus-primary)", way === id ? "border-(--color-text-primary)" : "border-black/10 hover:border-black/25 dark:border-white/12 dark:hover:border-white/30")}>
                <input type="radio" name="setup-way" className="sr-only" checked={way === id} onChange={() => (setWay(id), setError(""))} />
                <Mark size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{name}</span>
                  <span className="block text-body-sm text-(--color-text-secondary)">{ready[id] ? "Connected" : about}</span>
                </span>
                {ready[id] && <Check aria-hidden className="size-4 shrink-0 text-(--color-success-default)" />}
              </label>
            ))}
          </fieldset>
          {way === "telegram" && view.sharedBot && !(m.telegram && !m.telegram.shared) ? <OneTap bot={m.telegram} working={working} act={act} onStarted={() => void refresh().then(() => answer({ step: "messages" }))} /> : way === "telegram" ? <Telegram key={m.telegram?.id} bot={m.telegram} working={working} act={act} /> : <Sendblue number={m.sendblue?.number} working={working} act={act} />}
          <Problem>{error}</Problem>
        </>
      )}
      {!canMessage(m) ? skip : (
        <button type="button" disabled={busy || working} onClick={() => answer({ step: "messages" })} className={plainPrimary}>{view.done.includes("messages") ? "Save" : "Continue"}</button>
      )}
    </div>
  );
}

type WayProps = { working: boolean; act: (fn: () => Promise<unknown>) => Promise<void> };

const ASK_EVERY = 2_500;
/** KoreFi's own bot: they open it and press Start, and setup moves on by itself. */
function OneTap({ bot, working, act, onStarted }: WayProps & { bot: SetupView["messaging"]["telegram"]; onStarted: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const started = useRef(onStarted);
  useEffect(() => void (started.current = onStarted));
  const waiting = !bot?.chat;
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const link = () =>
      mc.telegramLink().then(
        (r) => alive && (setUrl(r.url ?? ""), setError(r.url ? "" : "KoreFi's Telegram bot isn't set up on this site.")),
        (e: Error) => alive && setError(e.message),
      );
    void link();
    // The link lasts half an hour; this keeps a page left open from showing an old one.
    const renew = setInterval(() => void link(), 5 * 60_000);
    const ask = async () => {
      const m = document.hidden ? null : await mc.telegramStarted().catch(() => null);
      if (!alive) return;
      if (m?.telegram?.chat) return started.current();
      timer = setTimeout(() => void ask(), ASK_EVERY);
    };
    void ask();
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(renew);
    };
  }, [waiting]);
  if (bot?.chat)
    return (
      <div className="flex flex-col items-start gap-3">
        <Done>{`${bot.name} messages ${bot.chat}`}</Done>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" disabled={working} onClick={() => void act(() => mc.testMessage(bot.id))} className={plainText}>Send a test</button>
          <button type="button" disabled={working} onClick={() => void act(() => mc.disconnect(bot.id))} className={plainText}>Use another Telegram account</button>
        </div>
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-(--color-text-secondary)">Open KoreFi in Telegram and press Start. This page moves on by itself.</p>
      {url && (
        <>
          <a href={url} target="_blank" rel="noreferrer" className={cn(plainPrimary, "gap-1.5")}>
            Open Telegram <ArrowUpRight aria-hidden className="size-4" />
          </a>
          <button type="button" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})} className={cn(plainText, "self-center")}>{copied ? "Link copied" : "Telegram is on my phone: copy the link"}</button>
        </>
      )}
      <Problem>{error}</Problem>
    </div>
  );
}

function Telegram({ bot, working, act }: WayProps & { bot: SetupView["messaging"]["telegram"] }) {
  const [token, setToken] = useState("");
  const [chats, setChats] = useState<{ id: string; title: string }[] | null>(null);
  if (!bot)
    return (
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void act(() => mc.connectTelegram(token));
        }}
        className="flex flex-col gap-4"
      >
        <ol className="list-decimal space-y-1 pl-5 text-(--color-text-secondary)">
          <li>
            In Telegram, open{" "}
            <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className={textLink}>
              @BotFather <ArrowUpRight aria-hidden className="size-3.5" />
            </a>{" "}
            and send it /newbot.
          </li>
          <li>Give your bot a name. BotFather replies with a token.</li>
          <li>Paste the token here.</li>
        </ol>
        <TextField className={plainField} label="Bot token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" autoComplete="off" spellCheck={false} />
        <button type="submit" disabled={working || !token.trim()} className={plainSecondary}>{working ? "Checking with Telegram…" : "Connect bot"}</button>
      </form>
    );
  const handle = bot.name.replace(/^@/, "");
  const drop = (
    <button type="button" disabled={working} onClick={() => void act(() => mc.disconnect(bot.id))} className={plainText}>Use another bot</button>
  );
  if (bot.chat && !chats)
    return (
      <div className="flex flex-col items-start gap-3">
        <Done>{`${bot.name} messages ${bot.chat}`}</Done>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" disabled={working} onClick={() => void act(() => mc.testMessage(bot.id))} className={plainText}>Send another test</button>
          <button type="button" disabled={working} onClick={() => void act(async () => setChats(await mc.findChats(bot.id)))} className={plainText}>Change the chat</button>
          {drop}
        </div>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-3">
      <Done>{`${bot.name} is connected`}</Done>
      <p>
        Now open{" "}
        <a href={`https://t.me/${handle}`} target="_blank" rel="noreferrer" className={textLink}>
          @{handle} <ArrowUpRight aria-hidden className="size-3.5" />
        </a>{" "}
        and send it any message, so I know where to write to you. For a group, add the bot to it and write there.
      </p>
      <button type="button" disabled={working} onClick={() => void act(async () => setChats(await mc.findChats(bot.id)))} className={cn(plainSecondary, plainInline)}>{working ? "Looking…" : "I've sent it, find my chat"}</button>
      {chats &&
        (chats.length ? (
          <ul aria-label="Chats" className="w-full divide-y divide-black/6 rounded-large border border-black/10 dark:divide-white/8 dark:border-white/12">
            {chats.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 truncate">{c.title}</span>
                <button
                  type="button"
                  disabled={working}
                  aria-label={`Use ${c.title} and send a test`}
                  onClick={() =>
                    void act(async () => {
                      await mc.setDefaultChat(bot.id, c.id, c.title);
                      setChats(null);
                      await mc.testMessage(bot.id, c.id);
                    })
                  }
                  className={cn(plainText, "shrink-0")}
                >
                  Use and send a test
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-(--color-text-secondary)">{`Nothing yet. Send @${handle} a message, wait a few seconds, then try again.`}</p>
        ))}
      {drop}
    </div>
  );
}

function Sendblue({ number, working, act }: WayProps & { number?: string }) {
  const [open, setOpen] = useState(false);
  if (number && !open)
    return (
      <div className="flex flex-col items-start gap-3">
        <Done>{`Connected. Messages come from ${number}`}</Done>
        <button type="button" onClick={() => setOpen(true)} className={plainText}>Use other keys or another number</button>
      </div>
    );
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget)) as { keyId: string; secret: string; from: string; to: string };
        void act(async () => {
          await mc.connectSendblue(f);
          setOpen(false);
        });
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-(--color-text-secondary)">
        Your keys and number are in your{" "}
        <a href="https://dashboard.sendblue.com" target="_blank" rel="noreferrer" className={textLink}>
          Sendblue dashboard <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
        . On its free plan, add your phone as a contact there and text the number once first.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField className={plainField} label="API key ID" name="keyId" autoComplete="off" spellCheck={false} />
        <TextField className={plainField} label="API secret key" name="secret" type="password" autoComplete="new-password" />
        <TextField className={plainField} label="Sendblue number" name="from" type="tel" autoComplete="off" placeholder="+13125550183" />
        <TextField className={plainField} label="Your own phone" name="to" type="tel" autoComplete="tel" placeholder="+13125550142" />
      </div>
      <button type="submit" disabled={working} className={plainSecondary}>{working ? "Sending a test…" : "Connect and text me a test"}</button>
      {number && <button type="button" onClick={() => setOpen(false)} className={cn(plainText, "self-start")}>Keep {number}</button>}
    </form>
  );
}

// ───────────────────────── Check the details ─────────────────────────

const HOURS = [
  { key: "weekdays", label: "Weekdays", placeholder: "6:30 AM–7 PM" },
  { key: "weekends", label: "Weekends", placeholder: "7 AM–7 PM" },
] as const;

/** Only what they changed, so something their Claude added while this was open isn't saved over. */
const changed = (shown: SetupView["notes"], now: SetupView["notes"]) => Object.fromEntries(SETUP_NOTES.filter((n) => now[n] !== shown[n]).map((n) => [n, now[n]]));

export function DetailsCard({ view, busy, answer }: CardProps) {
  const [name, setName] = useState(view.name);
  const [timezone, setTimezone] = useState(view.timezone);
  const [shown] = useState(view);
  const [notes, setNotes] = useState(view.notes);
  // Recipes and the rest are only here when their files had some.
  const more = MORE_NOTES.filter((n) => view.notes[n]);
  const note = (n: SetupNote, label = NOTE_FIELDS[n].label) => <NoteArea key={n} id={`setup-${n}`} label={label} max={noteMax(n)} value={notes[n]} placeholder={NOTE_FIELDS[n].placeholder} onChange={(v) => setNotes((x) => ({ ...x, [n]: v }))} />;
  const [outlets, setOutlets] = useState(() => view.outlets.map((o, id) => ({ ...o, was: o.name, id })));
  const ids = useRef(view.outlets.length);
  const set = (id: number, patch: Partial<SetupOutlet>) => setOutlets((l) => l.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const first = outlets[0];
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "review", name, timezone, shown: shown.outlets.map((o) => o.name), notes: changed(shown.notes, notes), outlets: outlets.map(({ was, name, weekdays, weekends }) => ({ was, name, weekdays, weekends })) });
      }}
      className={cn(card, "flex w-full flex-col gap-5 p-4 sm:p-5")}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField className={plainField} label="Restaurant name" value={name} maxLength={FIELD_MAX} onChange={(e) => setName(e.target.value)} />
        <Select className={plainField} label="Time zone" value={timezone} onChange={(e) => setTimezone(e.target.value)} options={TIMEZONES.map((t) => ({ value: t.value, label: t.label }))} />
      </div>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 font-medium">{outlets.length === 1 ? "Outlet" : `${outlets.length} outlets`}</legend>
        {outlets.map((o, i) => (
          <div key={o.id} role="group" aria-label={o.name || `Outlet ${i + 1}`} className="grid gap-3 sm:grid-cols-[1.3fr_1fr_1fr_auto] sm:items-end">
            <TextField className={plainField} label="Name" placeholder="Street or area" value={o.name} maxLength={FIELD_MAX} onChange={(e) => set(o.id, { name: e.target.value })} />
            {HOURS.map((h) => (
              <TextField key={h.key} className={plainField} label={h.label} placeholder={h.placeholder} value={o[h.key]} maxLength={FIELD_MAX} autoComplete="off" onChange={(e) => set(o.id, { [h.key]: e.target.value })} />
            ))}
            {outlets.length > 1 && (
              <button type="button" aria-label={`Remove ${o.name || `outlet ${i + 1}`}`} onClick={() => setOutlets(outlets.filter((x) => x.id !== o.id))} className="grid size-8 place-items-center justify-self-end rounded-medium text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary) sm:mb-1">
                <X aria-hidden className="size-4" />
              </button>
            )}
          </div>
        ))}
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {outlets.length < OUTLETS_MAX && <button type="button" onClick={() => setOutlets([...outlets, { id: ids.current++, was: "", name: "", weekdays: "", weekends: "" }])} className={plainText}>Add an outlet</button>}
          {outlets.length > 1 && (first.weekdays || first.weekends) && <button type="button" onClick={() => setOutlets(outlets.map((o) => ({ ...o, weekdays: first.weekdays, weekends: first.weekends })))} className={plainText}>Use the first outlet&apos;s hours for all</button>}
        </div>
      </fieldset>
      {note("about")}
      {/* An empty menu is easiest pasted in whole. */}
      {view.notes.menu ? <MenuEditor value={notes.menu} onChange={(menu) => setNotes((x) => ({ ...x, menu }))} /> : note("menu", "Menu, one section per line")}
      {more.map((n) => note(n))}
      <button type="submit" disabled={busy} className={plainPrimary}>{busy ? "Saving…" : view.done.includes("review") ? "Save" : "Looks right, finish"}</button>
    </form>
  );
}

// ───────────────────────── Knowledge base ─────────────────────────

/** What the details card doesn't ask for. */
const MORE_NOTES = SETUP_NOTES.filter((n) => n !== "about" && n !== "menu");

export function KnowledgeCard({ view, busy, answer }: CardProps) {
  const [shown] = useState(view.notes);
  const [notes, setNotes] = useState(view.notes);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "knowledge", notes: changed(shown, notes) });
      }}
      className={cn(card, "flex w-full flex-col gap-4 p-4 sm:p-5")}
    >
      {MORE_NOTES.map((n) => (
        <NoteArea key={n} id={`setup-${n}`} label={NOTE_FIELDS[n].label} max={noteMax(n)} value={notes[n]} placeholder={NOTE_FIELDS[n].placeholder} onChange={(v) => setNotes((x) => ({ ...x, [n]: v }))} />
      ))}
      <button type="submit" disabled={busy} className={cn(plainPrimary, "mt-1")}>{busy ? "Saving…" : "Save"}</button>
    </form>
  );
}

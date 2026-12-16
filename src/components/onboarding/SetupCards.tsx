"use client";
// The bigger cards in a new restaurant's setup (Setup): where KoreFi messages the owner, the outlets' hours and
// managers, and the knowledge base.
import { useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { SendblueMark, TelegramMark } from "@/components/moncafe/parts";
import { Checkbox } from "@/components/ui/Checkbox";
import { FieldShell, fieldClass, TextField } from "@/components/ui/TextField";
import { mc } from "@/lib/moncafe/client";
import { FIELD_MAX, NOTE_MAX } from "@/lib/moncafe/knowledge";
import type { Me } from "@/lib/moncafe/people";
import { canMessage, SETUP_NOTES, type OutletHours, type SetupAnswer, type SetupNote, type SetupView } from "@/lib/moncafe/setup";
import { cn } from "@/lib/utils";
import { glassCard as card, glassCardField, glassInline, glassPrimary, glassSecondary, glassText } from "./GlassPage";

export type CardProps = { view: SetupView; me: Me; busy: boolean; answer: (a: SetupAnswer) => void };

/** Something KoreFi has really done. */
export const Done = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-start gap-2 text-(--color-text-secondary)">
    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-(--color-success-default)" />
    <span className="min-w-0 break-words">{children}</span>
  </p>
);

const Problem = ({ children }: { children: string }) => children && <p role="alert" className="text-(--color-text-danger)">{children}</p>;
/** The second button, lifted off the card it sits on. */
const connect = cn(glassSecondary, "dark:bg-white/10 dark:hover:bg-white/15");
const textLink = "inline-flex items-center gap-0.5 text-(--color-text-clickable) hover:underline";

// ───────────────────────── Messages ─────────────────────────

const WAYS = [
  { id: "telegram", name: "Telegram", about: "Free. Takes about 2 minutes", Mark: TelegramMark },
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
  if (me.role !== "admin" && !canMessage(m)) return <div className={cn(card, "w-full p-4 sm:p-5")}>Only an admin of {view.name} can connect this. Ask them to sign in and carry on from here.</div>;
  const ready = { telegram: !!m.telegram?.chat, sendblue: !!m.sendblue };
  return (
    <div className={cn(card, "flex w-full flex-col gap-5 p-4 sm:p-5")}>
      {me.role === "admin" && (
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
          {way === "telegram" ? <Telegram key={m.telegram?.id} bot={m.telegram} working={working} act={act} /> : <Sendblue number={m.sendblue?.number} working={working} act={act} />}
          <Problem>{error}</Problem>
        </>
      )}
      {canMessage(m) && (
        <button type="button" disabled={busy || working} onClick={() => answer({ step: "messages" })} className={glassPrimary}>{view.done.includes("messages") ? "Save" : "Continue"}</button>
      )}
    </div>
  );
}

type WayProps = { working: boolean; act: (fn: () => Promise<unknown>) => Promise<void> };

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
        <TextField className={glassCardField} label="Bot token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" autoComplete="off" spellCheck={false} />
        <button type="submit" disabled={working || !token.trim()} className={connect}>{working ? "Checking with Telegram…" : "Connect bot"}</button>
      </form>
    );
  const handle = bot.name.replace(/^@/, "");
  const drop = (
    <button type="button" disabled={working} onClick={() => void act(() => mc.disconnect(bot.id))} className={glassText}>Use another bot</button>
  );
  if (bot.chat && !chats)
    return (
      <div className="flex flex-col items-start gap-3">
        <Done>{`${bot.name} messages ${bot.chat}`}</Done>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" disabled={working} onClick={() => void act(() => mc.testMessage(bot.id))} className={glassText}>Send another test</button>
          <button type="button" disabled={working} onClick={() => void act(async () => setChats(await mc.findChats(bot.id)))} className={glassText}>Change the chat</button>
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
      <button type="button" disabled={working} onClick={() => void act(async () => setChats(await mc.findChats(bot.id)))} className={cn(connect, glassInline)}>{working ? "Looking…" : "I've sent it, find my chat"}</button>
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
                  className={cn(glassText, "shrink-0")}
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
        <button type="button" onClick={() => setOpen(true)} className={glassText}>Use other keys or another number</button>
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
        <TextField className={glassCardField} label="API key ID" name="keyId" autoComplete="off" spellCheck={false} />
        <TextField className={glassCardField} label="API secret key" name="secret" type="password" autoComplete="new-password" />
        <TextField className={glassCardField} label="Sendblue number" name="from" type="tel" autoComplete="off" placeholder="+13125550183" />
        <TextField className={glassCardField} label="Your own phone" name="to" type="tel" autoComplete="tel" placeholder="+13125550142" />
      </div>
      <button type="submit" disabled={working} className={connect}>{working ? "Sending a test…" : "Connect and text me a test"}</button>
      {number && <button type="button" onClick={() => setOpen(false)} className={cn(glassText, "self-start")}>Keep {number}</button>}
    </form>
  );
}

// ───────────────────────── Hours and managers ─────────────────────────

const PARTS = [
  { key: "weekdays", label: "Weekdays", placeholder: "6:30 AM–7 PM" },
  { key: "weekends", label: "Weekends", placeholder: "7 AM–7 PM" },
  { key: "manager", label: "Manager", placeholder: "Name" },
] as const;
type Part = (typeof PARTS)[number]["key"];
const sameAll = (list: OutletHours[]) => list.every((o) => PARTS.every((p) => o[p.key] === list[0][p.key]));

export function HoursCard({ view, busy, answer }: CardProps) {
  const [list, setList] = useState(view.hours);
  const [each, setEach] = useState(() => !sameAll(view.hours));
  const set = (i: number | null, key: Part, v: string) => setList((l) => l.map((o, n) => (i === null || i === n ? { ...o, [key]: v } : o)));
  const empty = list.every((o) => PARTS.every((p) => !o[p.key].trim()));
  const fields = (o: OutletHours, i: number | null) => (
    <div className="grid gap-3 sm:grid-cols-3">
      {PARTS.map((p) => (
        <TextField key={p.key} className={glassCardField} label={p.label} placeholder={p.placeholder} maxLength={FIELD_MAX} autoComplete="off" value={o[p.key]} onChange={(e) => set(i, p.key, e.target.value)} />
      ))}
    </div>
  );
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "hours", outlets: list });
      }}
      className={cn(card, "flex w-full flex-col gap-5 p-4 sm:p-5")}
    >
      {each
        ? list.map((o, i) => (
            <fieldset key={o.name}>
              <legend className="mb-2 font-medium break-words">{o.name}</legend>
              {fields(o, i)}
            </fieldset>
          ))
        : fields(list[0], null)}
      {list.length > 1 && (
        <Checkbox
          checked={!each}
          label={"Same for every outlet"}
          onChange={() => {
            // Back to one for all: everyone gets the first outlet's, which is what the fields then show.
            if (each) setList((l) => l.map((o) => ({ ...l[0], name: o.name })));
            setEach(!each);
          }}
        />
      )}
      <button type="submit" disabled={busy} className={glassPrimary}>{busy ? "Saving…" : view.done.includes("hours") ? "Save" : empty ? "Skip for now" : "Save and continue"}</button>
    </form>
  );
}

// ───────────────────────── Knowledge base ─────────────────────────

export const NOTE_FIELDS: Record<SetupNote, { label: string; placeholder: string }> = {
  about: { label: "About your restaurant", placeholder: "A neighborhood cafe with coffee, breakfast and lunch. We sell in store and on DoorDash." },
  menu: { label: "Menu", placeholder: "Coffee: latte, cappuccino, cold brew\nBreakfast: avocado toast, breakfast burrito" },
  suppliers: { label: "Suppliers", placeholder: "Milk and dairy: order by 2 PM for next-morning delivery" },
  recipes: { label: "Recipes", placeholder: "Latte (12 oz): 2 espresso shots, 9 oz steamed milk" },
  howTo: { label: "How-tos and rules for staff", placeholder: "Refunds: the shift lead approves any refund over $15" },
  opening: { label: "Opening checklist, one task per line", placeholder: "Turn on the espresso machine\nCount the cash drawer" },
};

export function KnowledgeCard({ view, busy, answer }: CardProps) {
  const [notes, setNotes] = useState(view.notes);
  const empty = SETUP_NOTES.every((n) => !notes[n].trim());
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "knowledge", notes });
      }}
      className={cn(card, "flex w-full flex-col gap-4 p-4 sm:p-5")}
    >
      {SETUP_NOTES.map((n) => {
        const left = NOTE_MAX - notes[n].length;
        return (
          <FieldShell key={n} id={`setup-${n}`} label={NOTE_FIELDS[n].label} hint={left < 300 ? `${left} characters left` : undefined}>
            <textarea
              id={`setup-${n}`}
              aria-describedby={left < 300 ? `setup-${n}-msg` : undefined}
              rows={Math.min(10, Math.max(2, notes[n].split("\n").length + 1))}
              maxLength={NOTE_MAX}
              value={notes[n]}
              placeholder={NOTE_FIELDS[n].placeholder}
              onChange={(e) => setNotes((x) => ({ ...x, [n]: e.target.value }))}
              className={cn(fieldClass, glassCardField, "h-auto py-3")}
            />
          </FieldShell>
        );
      })}
      <button type="submit" disabled={busy} className={cn(glassPrimary, "mt-1")}>{busy ? "Saving…" : view.done.includes("knowledge") ? "Save" : empty ? "Skip for now" : "Save and continue"}</button>
    </form>
  );
}

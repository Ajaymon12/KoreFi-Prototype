"use client";
// A new restaurant's setup as a chat, after Razorpay's agentic onboarding: KoreFi asks one thing at a time, each with
// its own card, and the panel beside it fills in. The chat is drawn from what's saved (lib/moncafe/setup), so closing
// the page and coming back carries on at the same step. The messages are scripted; AI only reads the website and files.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Circle, CircleDot } from "lucide-react";
import { cn } from "@/lib/utils";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import { parseMenu } from "@/lib/moncafe/menuText";
import type { Me } from "@/lib/moncafe/people";
import { canMessage, DELIVERY_APPS, missingInfo, nextStep, SETUP_NOTES, type Messaging, type SetupAnswer, type SetupStep, type SetupView } from "@/lib/moncafe/setup";
import { TIMEZONES } from "@/lib/moncafe/time";
import { GlassMark, glassLink } from "./GlassPage";
import { PlainFrame, plainCard as card, plainInline, plainPrimary, plainSecondary, plainSheet, plainText } from "./PlainPage";
import { count, day, money, SalesUpload } from "./SalesUpload";
import { AddCard } from "./AddCard";
import { ClaudeCard } from "./ClaudeCard";
import { NOTE_FIELDS } from "./NoteArea";
import { DetailsCard, Done, KnowledgeCard, MessagesCard, type CardProps } from "./SetupCards";

const listed = (names: string[], max = 4) => (names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", "));
const zoneName = (tz: string) => TIMEZONES.find((t) => t.value === tz)?.label ?? tz;
const messagesTo = (m: Messaging) => [m.telegram?.chat && `Telegram (${m.telegram.chat})`, m.sendblue && `Sendblue (${m.sendblue.number})`].filter(Boolean).join(" and ") || "Not connected";
const hoursSet = (v: SetupView) => v.outlets.filter((o) => o.weekdays || o.weekends).length;
const moreNotes = (v: SetupView) => SETUP_NOTES.filter((n) => n !== "about" && n !== "menu" && v.notes[n]).map((n) => NOTE_FIELDS[n].label.split(",")[0]);

/** What the agents still need to know before they can help. */
const missing = (v: SetupView) => [...missingInfo(v.notes, v.outlets), ...(canMessage(v.messaging) ? [] : ["where to message you"])];

/** What "Change" says in the chat, and which parts have it. */
const CHANGE = { review: "my restaurant's details", messages: "where you message me", sales: "my sales", knowledge: "the knowledge base", add: "what you know", claude: "my Claude" } as const;
type Editable = keyof typeof CHANGE;

export function Setup() {
  const me = useMe();
  const setup = useMc(() => mc.setup());
  const signOut = async () => {
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    window.location.assign("/access");
  };
  return (
    <PlainFrame
      right={
        <>
          {me && <Link href="/workflows" className={cn(glassLink, "shrink-0")}>Workflows</Link>}
          <button type="button" onClick={() => void signOut()} className={cn(glassLink, "shrink-0")}>Sign out</button>
          {me && (
            <span className="order-first hidden h-8.5 min-w-0 items-center rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) px-3.5 text-body-sm text-(--color-text-secondary) sm:flex">
              <span className="truncate">{me.email}</span>
            </span>
          )}
        </>
      }
    >
      {setup.error ? (
        <main className="m-auto max-w-md p-6 text-center text-body-md">
          <p role="alert">{setup.error.message}</p>
          <Link href="/" className="mt-3 inline-block text-(--color-text-clickable) hover:underline">Open KoreFi</Link>
        </main>
      ) : setup.data && me ? (
        <Chat me={me} view={setup.data} setView={setup.setData} />
      ) : (
        <p className="m-auto text-body-md text-(--color-text-secondary)">Loading your setup…</p>
      )}
    </PlainFrame>
  );
}

function Chat({ me, view, setView }: { me: Me; view: SetupView; setView: (v: SetupView) => void }) {
  const [picked, setPicked] = useState<Editable | null>(null);
  const [sales, setSales] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewer = me.role === "viewer";
  /** Skipped, and nothing looked at since. */
  const unseen = view.skipped && !view.checked;
  const next = nextStep(view);
  const finished = view.done.includes("review");
  // Finished the longer setup without connecting messages: asked like a change, at the end of the chat.
  const late: Editable | null = !viewer && finished && next === "messages" ? next : null;
  // Sales files given along with the rest are checked once setup is done.
  const editing = picked ?? late ?? (finished && !viewer && sales.length ? "sales" : null);
  const at = viewer ? null : (editing ?? next);
  const end = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // The newest message comes into view, and so does a card that opens up (a sales file that's been read), since its
  // buttons are at the bottom. Not a text box growing a line. The first time, without the glide.
  useEffect(() => {
    if (!body.current) return;
    let height = 0;
    const seen = new ResizeObserver(([e]) => {
      const now = e.contentRect.height;
      if (now > height + 60) end.current?.scrollIntoView({ block: "end", behavior: !height || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      height = now;
    });
    seen.observe(body.current);
    return () => seen.disconnect();
  }, []);
  // A step can also be shorter than the one before it.
  useEffect(() => {
    // In braces: newer browsers return a promise here, which React would take for a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
  }, [at, error]);

  const answer = async (a: SetupAnswer) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    let ok = true;
    try {
      setView(await mc.answerSetup(a));
      // A sales file may be followed by another, so that one stays open.
      if (a.step !== "sales") setPicked(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      ok = false;
    }
    setBusy(false);
    return ok;
  };
  const close = () => {
    setSales([]);
    setPicked(null);
  };
  const add = { view, busy, answer, onSales: (files: File[]) => { setSales(files); setPicked(null); }, onType: () => setPicked("knowledge"), onClose: close };
  const edit = (s: Editable) => {
    setError("");
    setPicked(s);
  };
  const props: CardProps = { view, me, busy, answer: (a) => void answer(a) };
  const refresh = () => mc.setup().then(setView, () => {});
  const did = (s: SetupStep) => view.done.includes(s);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 lg:flex-row">
      <Panel view={view} at={at} onEdit={viewer || !finished ? undefined : edit} />
      {/* Only the chat scrolls. `relative` holds the sr-only labels, which would otherwise stretch the page. */}
      <main className={cn(plainSheet, "relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:rgb(128_128_128/0.45)_transparent] [scrollbar-width:thin]")}>
        <div ref={body} className="mx-auto flex w-full max-w-[688px] flex-col gap-7 px-4 py-8 sm:px-6 lg:py-14">
          <h1 className="mb-1 text-page-title text-balance">{finished ? (unseen ? "You're in" : `${view.name} is set up`) : `Let's set up ${view.name}`}</h1>
          <Says>
            <p>{`Hi ${me.name.split(" ")[0]}, I'm KoreFi. Show me your website or any files you have, and I'll fill in your restaurant for you.`}</p>
            <p>Then connect your messages, check what I found, and you&apos;re done.</p>
            {at === "read" && <AddCard {...add} />}
          </Says>
          {view.skipped && <You>Skip for now</You>}
          {did("read") && !view.skipped && (
            <>
              <You>{view.readFrom ? `Read ${view.readFrom}` : "I'll type it in"}</You>
              {(did("messages") || at === "messages") && (
                <Says>
                  {view.readFrom && !finished && <Done>{foundLine(view)}</Done>}
                  <p>Where should I message you? Your agents will write to you there.</p>
                  {at === "messages" && !editing && <MessagesCard {...props} refresh={refresh} />}
                </Says>
              )}
            </>
          )}
          {did("messages") && !view.skipped && (
            <>
              <You>{canMessage(view.messaging) ? `Message me on ${messagesTo(view.messaging)}` : "I'll connect this later"}</You>
              {(finished || at === "review") && (
                <Says>
                  <p>{view.readFrom ? "Here's what I found. Change anything that's off, and fill in what's missing if you have it." : "Tell me about your restaurant. Only the name and one outlet are needed; the rest can wait."}</p>
                  {at === "review" && !editing && <DetailsCard {...props} />}
                </Says>
              )}
            </>
          )}
          {finished && (
            <>
              {!view.skipped && <You>Looks right</You>}
              <Finished view={view} onEdit={viewer || editing ? undefined : edit} />
            </>
          )}
          {editing && (
            <>
              <You>{late && !picked ? "What's next?" : editing === "add" ? "Add my files or website" : editing === "claude" ? "Add it with my Claude" : view.sales || editing !== "sales" ? editing === "messages" && !canMessage(view.messaging) ? "Connect my messages" : `Change ${CHANGE[editing]}` : "Add my sales"}</You>
              <Says>
                <p>
                  {late && !picked
                    ? "One thing is missing: where to message you."
                    : editing === "claude"
                      ? "If your Claude already has your recipes, menus or Google Drive, it can send them to me."
                    : editing === "add"
                      ? "Give me whatever you have. I'll show you what I found before saving anything."
                    : editing === "sales" && sales.length
                      ? "These files have sales in them. Check what I read, then save it."
                    : editing === "sales"
                      ? "Upload an export from your POS, or fill in the Excel template. I'll show you what I read before saving anything. New outlets and delivery apps are added from the file."
                      : editing === "knowledge"
                        ? "Write or paste what you have, and leave the rest blank."
                        : editing === "messages" && !canMessage(view.messaging)
                          ? "Pick where your agents should write to you."
                          : "Sure. Make your change and save it."}
                </p>
                {editing === "add" && <AddCard {...add} />}
                {editing === "claude" && <ClaudeCard view={view} setView={setView} me={me} onClose={() => setPicked(null)} />}
                {editing === "review" && <DetailsCard {...props} />}
                {editing === "messages" && <MessagesCard {...props} refresh={refresh} />}
                {editing === "knowledge" && <KnowledgeCard {...props} />}
                {editing === "sales" && (
                  <div className={cn(card, "w-full p-4 sm:p-5")}>
                    <SalesUpload role={me.role} queue={sales} onChange={() => props.answer({ step: "sales" })}>
                      <button type="button" disabled={busy} onClick={close} className={view.sales ? plainPrimary : cn(plainText, "self-center")}>{view.sales ? "Done" : "Not now"}</button>
                    </SalesUpload>
                  </div>
                )}
                {(picked === "review" || picked === "knowledge") && <button type="button" disabled={busy} onClick={() => setPicked(null)} className={plainText}>Keep it as it was</button>}
              </Says>
            </>
          )}
          {viewer && next && <Says><p>Someone with editor or admin access is setting this up. You&apos;ll see the sales here when they&apos;re done.</p></Says>}
          {error && <p role="alert" className="pl-11 text-body-md text-(--color-text-danger)">{error}</p>}
          <div ref={end} aria-hidden className="-mt-6 h-6 shrink-0 scroll-mb-4" />
        </div>
      </main>
    </div>
  );
}

/** What reading their website or menu turned up. */
function foundLine(v: SetupView) {
  const items = parseMenu(v.notes.menu).reduce((n, s) => n + s.items.length, 0);
  const hours = hoursSet(v);
  return `Found ${count(v.outlets.length, "outlet")}${hours ? (hours === v.outlets.length ? " with hours" : `, hours for ${hours}`) : ""}${items ? ` and ${count(items, "menu item")}` : ""}`;
}

// ───────────────────────── Messages ─────────────────────────

function Says({ children }: { children: React.ReactNode }) {
  return (
    <div className="kf-fade flex gap-3">
      <GlassMark small />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3 pt-1 text-body-md text-(--color-text-primary)">
        <span className="sr-only">KoreFi said:</span>
        {children}
      </div>
    </div>
  );
}

const You = ({ children }: { children: React.ReactNode }) => (
  <p className="kf-fade ml-11 max-w-[85%] self-end rounded-large bg-[#ece8e5] px-4 py-2.5 text-body-md dark:bg-[#2a2826] break-words text-(--color-text-primary)">
    <span className="sr-only">You said: </span>
    {children}
  </p>
);

// ───────────────────────── Finished ─────────────────────────

function Finished({ view, onEdit }: { view: SetupView; onEdit?: (s: Editable) => void }) {
  const s = view.sales;
  const left = missing(view);
  const unseen = view.skipped && !view.checked;
  return (
    <Says>
      <p>{s ? "Here's a first look at your sales." : unseen ? (missingInfo(view.notes, view.outlets).length ? "Your agents need to know your restaurant before they can help. Add it whenever you're ready." : "That's what your agents need to know about your restaurant.") : "You're all set. When you have a minute, add your sales and I'll show you how each outlet is doing."}</p>
      {s && (
        <div className={cn(card, "flex w-full flex-col gap-6 p-4 sm:p-5")}>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
            <Stat label="Gross sales" value={money(s.totals.gross)} sub={`over ${count(s.days, "day")}`} />
            <Stat label="Net sales" value={money(s.totals.gross - s.totals.discounts - s.totals.refunds)} sub="after discounts and refunds" />
            <Stat label="Average day" value={money(s.totals.gross / s.days)} sub="gross sales" />
            <Stat label="Best day" value={money(s.best.gross)} sub={day(s.best.date)} />
          </dl>
          <Bars title="By outlet" list={s.outlets} />
          <Bars title="By channel" list={s.channels} />
        </div>
      )}
      {left.length > 0 && <p><span className="font-medium">Still to add:</span> {left.join(", ")}</p>}
      <p>You can make workflows now: KoreFi does a job on a schedule or when you message it, using what you&apos;ve told me here.</p>
      <Link href="/workflows" className={cn(plainPrimary, plainInline)}>{onEdit ? "Create a workflow" : "See the workflows"}</Link>
      {onEdit && (
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => onEdit("add")} className={cn(plainSecondary, plainInline)}>Add files or website</button>
          <button type="button" onClick={() => onEdit("claude")} className={cn(plainSecondary, plainInline)}>Add with Claude</button>
          <button type="button" onClick={() => onEdit("sales")} className={cn(plainSecondary, plainInline)}>{s ? "Add or change sales" : "Add sales"}</button>
          {moreNotes(view).length > 0 && <button type="button" onClick={() => onEdit("knowledge")} className={cn(plainSecondary, plainInline, "lg:hidden")}>Change recipes and how-tos</button>}
          {/* On a wide window these are in the panel. */}
          <button type="button" onClick={() => onEdit("review")} className={cn(plainSecondary, plainInline, "lg:hidden")}>Change details</button>
          <button type="button" onClick={() => onEdit("messages")} className={cn(plainSecondary, plainInline, canMessage(view.messaging) && "lg:hidden")}>{canMessage(view.messaging) ? "Change where I message you" : "Connect messages"}</button>
        </div>
      )}
    </Says>
  );
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="min-w-0">
    <dt className="text-body-sm text-(--color-text-secondary)">{label}</dt>
    <dd className="text-subtitle-md font-medium break-words tabular-nums">{value}</dd>
    <dd className="text-body-sm text-(--color-text-secondary)">{sub}</dd>
  </div>
);

const BARS = 8;
/** Gross sales side by side, biggest first. */
function Bars({ title, list }: { title: string; list: { name: string; gross: number }[] }) {
  const most = Math.max(...list.map((x) => x.gross), 1);
  const total = list.reduce((n, x) => n + x.gross, 0);
  return (
    <section aria-label={title}>
      <h3 className="mb-2 font-medium">{title}</h3>
      <ul className="space-y-2.5">
        {list.slice(0, BARS).map((x) => (
          <li key={x.name}>
            <div className="flex justify-between gap-4">
              <span className="min-w-0 truncate">{x.name}</span>
              <span className="shrink-0 tabular-nums">
                {money(x.gross)}
                {total > 0 && list.length > 1 && <span className="ml-2 text-(--color-text-secondary)">{Math.round((x.gross / total) * 100)}%</span>}
              </span>
            </div>
            <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-small bg-black/8 dark:bg-white/10">
              <div className="h-full rounded-small bg-(--color-primary)" style={{ width: `${Math.max(0, (x.gross / most) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {list.length > BARS && <p className="mt-2 text-body-sm text-(--color-text-secondary)">and {list.length - BARS} more</p>}
    </section>
  );
}

// ───────────────────────── The panel ─────────────────────────

const STEPS: { step: SetupStep; label: string }[] = [
  { step: "read", label: "Website and files" },
  { step: "messages", label: "Messages" },
  { step: "review", label: "Check the details" },
];

/** Beside the chat on a wide window, flat on the page like a sidebar. A progress bar above it otherwise. */
function Panel({ view, at, onEdit }: { view: SetupView; at: SetupStep | Editable | null; onEdit?: (s: Editable) => void }) {
  const skipped = (s: SetupStep) => view.done.includes(s) && (s === "messages" ? !canMessage(view.messaging) : view.skipped && (s === "read" ? !view.readFrom : !view.checked));
  const done = STEPS.filter((p) => view.done.includes(p.step) && !(view.skipped && skipped(p.step))).length;
  const now = STEPS.find((p) => p.step === at);
  const hours = hoursSet(view);
  const details: Record<SetupStep, string[]> = {
    read: [view.readFrom ? view.readFrom.replace(/^your/, "Your") : "Typed in"],
    messages: [messagesTo(view.messaging)],
    review: [view.outlets.length === 1 ? view.outlets[0].name : `${view.outlets.length} outlets: ${listed(view.outlets.map((o) => o.name))}`, hours === view.outlets.length ? "Hours set" : hours ? `Hours set for ${hours}` : "No hours yet", zoneName(view.timezone), view.notes.menu ? "Menu added" : "No menu yet"],
  };
  const more: { key: Editable; label: string; value: string }[] = [
    { key: "sales", label: "Sales", value: view.sales ? `${day(view.sales.from)} to ${day(view.sales.to)}${view.apps.length ? `, with ${listed(view.apps.map((a) => DELIVERY_APPS[a]))}` : ""}` : "" },
    { key: "knowledge", label: "Recipes and how-tos", value: listed(moreNotes(view)) },
  ];
  const change = (key: Editable, text = "Change") =>
    onEdit &&
    at !== key && (
      <button type="button" aria-label={text === "Connect" ? "Connect messages" : key === "add" ? "Add files or website" : `${text} ${CHANGE[key]}`} onClick={() => onEdit(key)} className={cn(plainText, "text-body-sm font-normal")}>
        {text}
      </button>
    );
  return (
    <aside aria-label="Setup progress" className="shrink-0 px-2 pb-1 lg:w-[260px] lg:overflow-y-auto lg:px-3 lg:py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 truncate text-subtitle-md font-medium">{view.name}</h2>
        <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{done === STEPS.length ? "All set" : `${done} of ${STEPS.length} done`}</span>
      </div>
      <div role="progressbar" aria-label="Setup" aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={done} className="mt-3 h-1.5 overflow-hidden rounded-small bg-black/8 dark:bg-white/10">
        <div className="h-full rounded-small bg-(--color-primary) transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / STEPS.length) * 100}%` }} />
      </div>
      {now && <p className="mt-2 text-body-sm text-(--color-text-secondary) lg:hidden">Now: {now.label}</p>}
      <ol className="mt-5 hidden flex-col gap-5 lg:flex">
        {STEPS.map(({ step, label }) => {
          const ok = view.done.includes(step);
          const skip = skipped(step);
          const Icon = ok && !skip ? Check : at === step ? CircleDot : Circle;
          return (
            <li key={step} aria-current={at === step ? "step" : undefined} className="flex gap-3 text-body-md">
              <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", ok && !skip ? "text-(--color-success-default)" : at === step ? "text-(--color-text-clickable)" : "text-(--color-text-tertiary)")} />
              <div className="min-w-0 flex-1">
                <p className={cn("flex items-center justify-between gap-2", ok || at === step ? "font-medium text-(--color-text-primary)" : "text-(--color-text-secondary)")}>
                  {label}
                  <span className="sr-only">{skip ? "skipped" : ok ? "done" : at === step ? "now" : "to do"}</span>
                  {ok && (step === "read" ? change("add", "Add") : change(step, skip ? (step === "messages" ? "Connect" : "Check") : "Change"))}
                </p>
                {ok && (
                  <ul className="kf-fade mt-1 space-y-0.5 text-body-sm break-words text-(--color-text-secondary)">
                    {(skip && step !== "messages" ? ["Skipped for now"] : details[step]).map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {view.done.includes("review") && (
        <div className="mt-5 hidden border-t border-[#e9e5e2] pt-4 lg:block dark:border-white/8">
          <h3 className="mb-3 text-body-sm text-(--color-text-secondary)">Any time</h3>
          <ul className="flex flex-col gap-3 text-body-md">
            {more.map((m) => (
              <li key={m.key}>
                <p className="flex items-center justify-between gap-2 font-medium">
                  {m.label}
                  {m.value || m.key === "sales" ? change(m.key, m.value ? "Change" : "Add") : change("add", "Add")}
                </p>
                {m.value && <p className="text-body-sm break-words text-(--color-text-secondary)">{m.value}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}

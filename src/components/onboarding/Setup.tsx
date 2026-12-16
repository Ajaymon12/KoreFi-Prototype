"use client";
// A new restaurant's setup as a chat, after Razorpay's agentic onboarding: KoreFi asks one thing at a time, each with
// its own card, and the panel beside it fills in. The chat is drawn from what's saved (lib/moncafe/setup), so closing
// the page and coming back carries on at the same step. Scripted: no AI.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Circle, CircleDot } from "lucide-react";
import { AppLogo } from "@/components/onboarding/marks";
import { Checkbox } from "@/components/ui/Checkbox";
import { Select } from "@/components/ui/Select";
import { FieldShell, fieldClass, TextField } from "@/components/ui/TextField";
import { cn } from "@/lib/utils";
import { mc, useMc, useMe } from "@/lib/moncafe/client";
import type { Me } from "@/lib/moncafe/people";
import { canMessage, DELIVERY_APP_IDS, DELIVERY_APPS, nextStep, SETUP_NOTES, SETUP_STEPS, type DeliveryAppId, type Messaging, type SetupAnswer, type SetupStep, type SetupView } from "@/lib/moncafe/setup";
import { TIMEZONES } from "@/lib/moncafe/time";
import { GlassFrame, GlassMark, glassCard as card, glassCardField, glassInline, glassLink, glassPrimary, glassSecondary, glassText, glassTitle } from "./GlassPage";
import { count, day, money, SalesUpload } from "./SalesUpload";
import { Done, HoursCard, KnowledgeCard, MessagesCard, NOTE_FIELDS, type CardProps } from "./SetupCards";

const listed = (names: string[], max = 4) => (names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", "));
const zoneName = (tz: string) => TIMEZONES.find((t) => t.value === tz)?.label ?? tz;
const appNames = (apps: DeliveryAppId[] | null) => (apps?.length ? listed(apps.map((a) => DELIVERY_APPS[a])) : "None");

export function Setup() {
  const me = useMe();
  const setup = useMc(() => mc.setup());
  const signOut = async () => {
    await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    window.location.assign("/access");
  };
  return (
    <GlassFrame
      corners
      className="h-dvh"
      right={
        <>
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
    </GlassFrame>
  );
}

const messagesTo = (m: Messaging) => [m.telegram?.chat && `Telegram (${m.telegram.chat})`, m.sendblue && `Sendblue (${m.sendblue.number})`].filter(Boolean).join(" and ") || "Not connected";
const hoursSet = (v: SetupView) => v.hours.filter((o) => o.weekdays || o.weekends).length;
const managersOf = (v: SetupView) => [...new Set(v.hours.map((o) => o.manager).filter(Boolean))];
const notesOf = (v: SetupView) => SETUP_NOTES.filter((n) => v.notes[n]).map((n) => NOTE_FIELDS[n].label.split(",")[0]);

/** What "Change" says in the chat, and which steps have it. */
const CHANGE = { restaurant: "my restaurant", messages: "where you message me", sales: "my sales", apps: "my delivery apps", hours: "hours and managers", knowledge: "the knowledge base" } as const;
type Editable = keyof typeof CHANGE;
const canEdit = (s: SetupStep | null): s is Editable => !!s && s in CHANGE;

function Chat({ me, view, setView }: { me: Me; view: SetupView; setView: (v: SetupView) => void }) {
  const [picked, setPicked] = useState<Editable | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewer = me.role === "viewer";
  const next = nextStep(view);
  // Finished before a step was added: that step is asked like a change, at the end of the chat.
  const late = !viewer && view.done.includes("review") && canEdit(next) ? next : null;
  const editing = picked ?? late;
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
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setView(await mc.answerSetup(a));
      setPicked(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const edit = (s: Editable) => {
    setError("");
    setPicked(s);
  };
  const props: CardProps = { view, me, busy, answer: (a) => void answer(a) };
  const refresh = () => mc.setup().then(setView, () => {});
  const did = (s: SetupStep) => view.done.includes(s);

  return (
    // The whole area scrolls, so the scrollbar is at the window's edge and the panel stays put. `relative` holds the
    // sr-only labels, which would otherwise stretch the page.
    <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3 [scrollbar-color:rgb(128_128_128/0.45)_transparent] [scrollbar-width:thin] lg:flex-row-reverse lg:px-6">
      <div className="sticky top-7 z-10 mt-7 shrink-0 lg:top-0 lg:mt-0 lg:flex lg:h-full lg:items-center lg:py-7">
        <Panel view={view} at={at} onEdit={viewer || !did("knowledge") ? undefined : edit} />
      </div>
      <main className="flex min-w-0 flex-1 flex-col lg:min-h-full lg:self-start">
        {/* Messages fade out under the top bar. Laid over them: a mask on the scroller would stop the panel's blur. */}
        <div aria-hidden className="pointer-events-none sticky top-0 z-5 mx-auto -mb-7 h-7 w-full max-w-[640px] shrink-0 bg-linear-to-b from-[#f7f5f3] to-transparent dark:from-black" />
        <div ref={body} className="m-auto flex w-full max-w-[640px] flex-col gap-7 px-4 py-8 sm:px-6">
          <div className="mb-2 flex flex-col items-center gap-6">
            <GlassMark />
            <h1 className={glassTitle}>{did("review") ? `${view.name} is set up` : <>Let&apos;s set up<br />{view.name}</>}</h1>
          </div>
          <Says>
            <p>{`Hi ${me.name.split(" ")[0]}, I'm KoreFi. I'll take you through it one step at a time.`}</p>
            <p>It takes about ten minutes: your outlets, where to message you, your sales, and what your agents should know. You can stop any time and carry on later.</p>
            {at === "welcome" && <button type="button" disabled={busy} onClick={() => props.answer({ step: "welcome" })} className={cn(glassPrimary, glassInline)}>Let&apos;s start</button>}
          </Says>

          {did("welcome") && (
            <>
              <You>Let&apos;s start</You>
              {(did("restaurant") || at === "restaurant") && (
                <Says>
                  <p>First, your restaurant. Check the name, list your outlets, and pick your time zone.</p>
                  {at === "restaurant" && !editing && <RestaurantCard {...props} />}
                </Says>
              )}
            </>
          )}
          {did("restaurant") && (
            <>
              <You>{`${view.name}: ${listed(view.outlets.filter((o) => !view.fromSales.includes(o)))}`}</You>
              {(did("messages") || at === "messages") && (
                <Says>
                  <Done>{`Saved ${count(view.outlets.length - view.fromSales.length, "outlet")} on ${zoneName(view.timezone)} time`}</Done>
                  <p>Where should I message you? Connect Telegram or Sendblue, and I&apos;ll send a test to check it works. Your agents will write to you there.</p>
                  {at === "messages" && !editing && <MessagesCard {...props} refresh={refresh} />}
                </Says>
              )}
            </>
          )}
          {did("messages") && (
            <>
              <You>{canMessage(view.messaging) ? `Message me on ${messagesTo(view.messaging)}` : "Nothing connected"}</You>
              {(did("sales") || at === "sales") && (
                <Says>
                  <p>Now your sales. Upload an export from your POS, or fill in our Excel template. I&apos;ll show you what I read before saving anything.</p>
                  {at === "sales" && !editing && <SalesCard {...props} refresh={() => void refresh()} />}
                </Says>
              )}
            </>
          )}
          {did("sales") && (
            <>
              <You>{view.sales ? `Uploaded ${count(view.sales.days, "day")} of sales` : "I'll add sales later"}</You>
              {(did("apps") || at === "apps") && (
                <Says>
                  {view.sales && <Done>{`Read ${money(view.sales.totals.gross)} in gross sales, ${day(view.sales.from)} to ${day(view.sales.to)}`}</Done>}
                  {view.fromSales.length > 0 && <Done>{`Added ${count(view.fromSales.length, "outlet")} from your file: ${listed(view.fromSales)}`}</Done>}
                  <p>Which delivery apps do you sell on? I&apos;ll note them for now. Connecting them comes later.</p>
                  {at === "apps" && !editing && <AppsCard {...props} />}
                </Says>
              )}
            </>
          )}
          {did("apps") && (
            <>
              <You>{view.apps?.length ? appNames(view.apps) : "None of these"}</You>
              {(did("hours") || at === "hours") && (
                <Says>
                  <p>When are you open, and who runs each outlet?</p>
                  {at === "hours" && !editing && <HoursCard {...props} />}
                </Says>
              )}
            </>
          )}
          {did("hours") && (
            <>
              <You>{hoursSet(view) || managersOf(view).length ? `Hours for ${hoursSet(view)} of ${count(view.hours.length, "outlet")}, ${managersOf(view).length ? `run by ${listed(managersOf(view))}` : "no managers yet"}` : "I'll add hours later"}</You>
              {(did("knowledge") || at === "knowledge") && (
                <Says>
                  <p>Last, your knowledge base: what your agents should know about the restaurant. Write or paste what you have and leave the rest blank. You can change it any time.</p>
                  {at === "knowledge" && !editing && <KnowledgeCard {...props} />}
                </Says>
              )}
            </>
          )}
          {did("knowledge") && (
            <>
              <You>{notesOf(view).length ? `Added: ${listed(notesOf(view), 6)}` : "I'll fill this in later"}</You>
              {(did("review") || at === "review" || editing) && (
                <Says>
                  <p>Here&apos;s everything I have. Check it, and change anything that&apos;s off.</p>
                  <Review view={view} onEdit={viewer || editing ? undefined : edit} />
                  {at === "review" && <button type="button" disabled={busy} onClick={() => props.answer({ step: "review" })} className={cn(glassPrimary, glassInline)}>Looks right, finish</button>}
                </Says>
              )}
            </>
          )}
          {did("review") && !editing && (
            <>
              <You>Looks right</You>
              <Finished view={view} onEdit={viewer ? undefined : edit} />
            </>
          )}
          {editing && (
            <>
              <You>{late && !picked ? "What's next?" : `Change ${CHANGE[editing]}`}</You>
              <Says>
                <p>{late && !picked ? "Setup has a new step since you finished. It only takes a few minutes." : "Sure. Make your change and save it."}</p>
                {editing === "restaurant" && <RestaurantCard {...props} />}
                {editing === "messages" && <MessagesCard {...props} refresh={refresh} />}
                {editing === "sales" && <SalesCard {...props} refresh={() => void refresh()} />}
                {editing === "apps" && <AppsCard {...props} />}
                {editing === "hours" && <HoursCard {...props} />}
                {editing === "knowledge" && <KnowledgeCard {...props} />}
                {/* Sales and messaging save as they're done, so there's nothing to take back there. */}
                {picked && picked !== "sales" && picked !== "messages" && <button type="button" disabled={busy} onClick={() => setPicked(null)} className={glassText}>Keep it as it was</button>}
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
  <p className="kf-fade ml-11 max-w-[85%] self-end rounded-large bg-[#e9e4e0]/90 px-4 py-2.5 dark:bg-[#232120]/90 text-body-md break-words text-(--color-text-primary)">
    <span className="sr-only">You said: </span>
    {children}
  </p>
);

// ───────────────────────── Cards ─────────────────────────

function RestaurantCard({ view, busy, answer }: CardProps) {
  const [name, setName] = useState(view.name);
  const [outlets, setOutlets] = useState(view.outlets.join("\n"));
  // Until they've chosen: the computer's own time zone, if KoreFi lists it.
  const [timezone, setTimezone] = useState(() => {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Asia/Calcutta", "Asia/Kolkata");
    return !view.done.includes("restaurant") && TIMEZONES.some((t) => t.value === here) ? here : view.timezone;
  });
  const list = outlets.split("\n").filter((o) => o.trim());
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        answer({ step: "restaurant", name, outlets: list, timezone });
      }}
      className={cn(card, "flex w-full flex-col gap-4 p-4 sm:p-5")}
    >
      <TextField className={glassCardField} label="Restaurant name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <FieldShell id="setup-outlets" label="Outlets, one per line" hint={list.length ? `${count(list.length, "outlet")}. Use the same names as in your sales reports.` : "Use the same names as in your sales reports."}>
        <textarea id="setup-outlets" aria-describedby="setup-outlets-msg" rows={Math.min(10, Math.max(3, list.length + 1))} value={outlets} placeholder={"Downtown\nUptown"} onChange={(e) => setOutlets(e.target.value)} className={cn(fieldClass, glassCardField, "h-auto py-3")} />
      </FieldShell>
      <Select className={glassCardField} label="Time zone" value={timezone} onChange={(e) => setTimezone(e.target.value)} options={TIMEZONES.map((t) => ({ value: t.value, label: t.label }))} />
      <button type="submit" disabled={busy} className={cn(glassPrimary, "mt-1")}>{busy ? "Saving…" : view.done.includes("restaurant") ? "Save" : "Save and continue"}</button>
    </form>
  );
}

function SalesCard({ view, me, busy, answer, refresh }: CardProps & { refresh: () => void }) {
  return (
    <div className={cn(card, "w-full p-4 sm:p-5")}>
      <SalesUpload role={me.role} onChange={refresh}>
        <button type="button" disabled={busy} onClick={() => answer({ step: "sales" })} className={view.sales ? glassPrimary : cn(glassText, "self-center")}>
          {view.sales ? "Continue with these sales" : view.done.includes("sales") ? "Continue without sales" : "Skip for now"}
        </button>
      </SalesUpload>
    </div>
  );
}

function AppsCard({ view, busy, answer }: CardProps) {
  // Apps already in their sales file are ticked for them.
  const [apps, setApps] = useState<DeliveryAppId[]>(() => view.apps ?? DELIVERY_APP_IDS.filter((a) => view.sales?.channels.some((c) => c.name === DELIVERY_APPS[a])));
  return (
    <div className={cn(card, "flex w-full flex-col gap-3 p-4 sm:p-5")}>
      {!view.apps && apps.length > 0 && <p className="text-(--color-text-secondary)">I ticked the ones in your sales file.</p>}
      <div role="group" aria-label="Delivery apps" className="flex flex-col gap-3">
        {DELIVERY_APP_IDS.map((a) => (
          <Checkbox
            key={a}
            checked={apps.includes(a)}
            onChange={() => setApps((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}
            label={
              <span className="flex items-center gap-2">
                <AppLogo app={a} />
                {DELIVERY_APPS[a]}
              </span>
            }
          />
        ))}
      </div>
      <button type="button" disabled={busy} onClick={() => answer({ step: "apps", apps })} className={cn(glassPrimary, "mt-1")}>{!apps.length ? "None of these" : view.apps ? "Save" : "Save and continue"}</button>
    </div>
  );
}

type Row = { step: Editable; label: string; value: string };
const rowsOf = (v: SetupView): Row[] => [
  { step: "restaurant", label: "Restaurant", value: v.name },
  { step: "restaurant", label: v.outlets.length === 1 ? "Outlet" : `${v.outlets.length} outlets`, value: v.outlets.join(", ") },
  { step: "restaurant", label: "Time zone", value: zoneName(v.timezone) },
  { step: "messages", label: "Messages", value: messagesTo(v.messaging) },
  { step: "sales", label: "Sales", value: v.sales ? `${money(v.sales.totals.gross)} gross, ${day(v.sales.from)} to ${day(v.sales.to)}` : "Not added yet" },
  { step: "apps", label: "Delivery apps", value: appNames(v.apps) },
  { step: "hours", label: "Hours", value: !hoursSet(v) ? "Not added yet" : hoursSet(v) === v.hours.length ? (v.hours.length === 1 ? "Set" : "Set for every outlet") : `Set for ${hoursSet(v)} of ${count(v.hours.length, "outlet")}` },
  { step: "hours", label: "Managers", value: listed(managersOf(v)) || "Not added yet" },
  { step: "knowledge", label: "Knowledge base", value: notesOf(v).join(", ") || "Not added yet" },
];

function Review({ view, onEdit }: { view: SetupView; onEdit?: (s: Editable) => void }) {
  const all = rowsOf(view);
  return (
    <ul className={cn(card, "w-full divide-y divide-black/6 dark:divide-white/8")}>
      {(Object.keys(CHANGE) as Editable[]).map((s) => (
        <li key={s} className="flex items-start gap-4 px-4 py-3.5">
          <dl className="min-w-0 flex-1 space-y-1.5">
            {all.filter((r) => r.step === s).map((r) => (
              <div key={r.label} className="grid gap-x-4 sm:grid-cols-[120px_1fr]">
                <dt className="text-(--color-text-secondary)">{r.label}</dt>
                <dd className="min-w-0 break-words">{r.value}</dd>
              </div>
            ))}
          </dl>
          {onEdit && <button type="button" aria-label={`Change ${CHANGE[s]}`} onClick={() => onEdit(s)} className={glassText}>Change</button>}
        </li>
      ))}
    </ul>
  );
}

function Finished({ view, onEdit }: { view: SetupView; onEdit?: (s: Editable) => void }) {
  const s = view.sales;
  if (!s)
    return (
      <Says>
        <p>{`Add your sales when you have them and I'll show you how each outlet is doing.`}</p>
        {onEdit && <button type="button" onClick={() => onEdit("sales")} className={cn(glassPrimary, glassInline)}>Add sales</button>}
      </Says>
    );
  return (
    <Says>
      <p>You&apos;re all set. Here&apos;s a first look at your sales.</p>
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
      <p>Your agents come next, and they&apos;ll work from these sales and your knowledge base. Until then you can add newer sales here any time.</p>
      {onEdit && <button type="button" onClick={() => onEdit("sales")} className={cn(glassSecondary, glassInline)}>Add or change sales</button>}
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

const PANEL: { step: SetupStep; label: string }[] = [
  { step: "restaurant", label: "Your restaurant" },
  { step: "messages", label: "Messages" },
  { step: "sales", label: "Sales" },
  { step: "apps", label: "Delivery apps" },
  { step: "hours", label: "Hours and managers" },
  { step: "knowledge", label: "Knowledge base" },
  { step: "review", label: "Review" },
];

/** Beside the chat on a wide window, a progress bar above it otherwise. */
function Panel({ view, at, onEdit }: { view: SetupView; at: SetupStep | null; onEdit?: (s: Editable) => void }) {
  const done = PANEL.filter((p) => view.done.includes(p.step)).length;
  const now = PANEL.find((p) => p.step === at);
  return (
    <aside aria-label="Setup progress" className={cn(card, "shrink-0 p-4 lg:max-h-full lg:w-[320px] lg:overflow-y-auto lg:p-6")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 truncate text-subtitle-md font-medium">{view.name}</h2>
        <span className="shrink-0 text-body-sm text-(--color-text-secondary)">{done === PANEL.length ? "All set" : `${done} of ${PANEL.length} done`}</span>
      </div>
      <div role="progressbar" aria-label="Setup" aria-valuemin={0} aria-valuemax={PANEL.length} aria-valuenow={done} className="mt-3 h-1.5 overflow-hidden rounded-small bg-black/8 dark:bg-white/10">
        <div className="h-full rounded-small bg-(--color-primary) transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / SETUP_STEPS.slice(1).length) * 100}%` }} />
      </div>
      {now && <p className="mt-2 text-body-sm text-(--color-text-secondary) lg:hidden">Now: {now.label}</p>}
      <ol className="mt-5 hidden flex-col gap-5 lg:flex">
        {PANEL.map(({ step, label }) => {
          const ok = view.done.includes(step);
          const skipped = ok && step === "sales" && !view.sales;
          const Icon = ok && !skipped ? Check : at === step ? CircleDot : Circle;
          return (
            <li key={step} aria-current={at === step ? "step" : undefined} className="flex gap-3 text-body-md">
              <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", ok && !skipped ? "text-(--color-success-default)" : at === step ? "text-(--color-text-clickable)" : "text-(--color-text-tertiary)")} />
              <div className="min-w-0 flex-1">
                <p className={cn("flex items-center justify-between gap-2", ok || at === step ? "font-medium text-(--color-text-primary)" : "text-(--color-text-secondary)")}>
                  {label}
                  <span className="sr-only">{ok ? (skipped ? "skipped" : "done") : at === step ? "now" : "to do"}</span>
                  {ok && onEdit && canEdit(step) && at !== step && (
                    <button type="button" aria-label={`Change ${CHANGE[step]}`} onClick={() => onEdit(step)} className={cn(glassText, "text-body-sm font-normal")}>
                      Change
                    </button>
                  )}
                </p>
                {ok && (
                  <ul className="kf-fade mt-1 space-y-0.5 text-body-sm break-words text-(--color-text-secondary)">
                    {rowsOf(view)
                      .filter((r) => r.step === step)
                      .map((r) => (
                        <li key={r.label}>{r.label.endsWith("outlets") ? `${r.label}: ${listed(view.outlets)}` : r.value}</li>
                      ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

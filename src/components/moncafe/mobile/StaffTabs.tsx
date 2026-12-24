"use client";
// The staff phone app's four tabs: Today, Shifts, Chats and You. Design: Figma "Staff" 1.7, 2.5, 7.2, 7.3, 8.1, 8.2.

import { useEffect, useState, type ReactNode } from "react";
import { Bell, CalendarClock, CalendarDays, Check, ChevronRight, ClipboardList, MessageCircle, Mic, Phone, UserRound, Volume2 } from "lucide-react";
import type { Me } from "@/lib/moncafe/people";
import { NEXT, useDemoLock } from "@/lib/moncafe/demoLock";
import { cantText, CHATS, chatName, dailyCount, dayOfMonth, due, first, hoursText, MOMENTS, mondayOf, nextShift, openAsk, shifts, unread, weekday, weekOf, type ChatId, type MomentId, type Shift, type StaffState, type Task } from "@/lib/moncafe/staffPractice";
import { STOCK_NAMES } from "@/lib/moncafe/stockList";
import { ClearStock } from "./ClearStock";
import { voiceName } from "./countSheets";
import type { VoiceId } from "@/lib/moncafe/countVoices";
import { Button, css, Notice, Row, Sheet } from "./phoneParts";
import { Composer, type Send } from "./StaffChat";
import { dayIndex, LockedTile, Tile, Tiles, ToDo, WeekBars } from "./Summary";
import { Art, type ArtName, clock, ShiftLine, staff, TabIcon } from "./staffParts";

export type TabId = "today" | "shifts" | "chats" | "you";
type Tab<T extends string> = { id: T; label: string; icon: ReactNode };
export const STAFF_TABS: Tab<TabId>[] = [
  { id: "today", label: "Today", icon: <TabIcon name="home" /> },
  { id: "shifts", label: "Shifts", icon: <TabIcon name="shifts" /> },
  { id: "chats", label: "Chats", icon: <TabIcon name="chat" /> },
  { id: "you", label: "You", icon: <TabIcon name="user" /> },
];

/** The sections, and KoreFi beside them: asking is one tap away on every tab. */
export function TabBar<T extends string>({ tabs, tab, badges, onTab, onAsk }: { /** Four: the highlight is a quarter wide. */ tabs: Tab<T>[]; tab: T; /** What's waiting: unread messages, or things to do. */ badges: Partial<Record<T, number>>; onTab: (t: T) => void; onAsk: () => void }) {
  return (
    <nav className={staff.tabs} aria-label="Sections">
      <div className={staff.pill}>
        <span aria-hidden className={staff.glide} style={{ transform: `translateX(${tabs.findIndex((t) => t.id === tab) * 100}%)` }} />
        {tabs.map((t) => (
          <button key={t.id} type="button" className={staff.tab} aria-current={tab === t.id ? "page" : undefined} aria-label={badges[t.id] ? `${t.label}, ${badges[t.id]} ${t.id === "chats" ? "unread" : "waiting"}` : undefined} onClick={() => onTab(t.id)}>
            {t.icon}
            {t.label}
            {!!badges[t.id] && <span className={staff.badge} aria-hidden>{badges[t.id]}</span>}
          </button>
        ))}
      </div>
      <button type="button" className={staff.ask} aria-label="Ask KoreFi" onClick={onAsk}>
        <Art name="korefi-chef" size={28} />
        Ask
      </button>
    </nav>
  );
}

export const Page = ({ title, detail, aside, children, room = 100 }: { title: string; detail?: string; aside?: ReactNode; children: ReactNode; /** Left clear at the bottom, for what floats there. */ room?: number }) => (
  <div className={`${staff.scroll} ${staff.page}`} style={{ paddingTop: "var(--top, env(safe-area-inset-top))", paddingBottom: `calc(${room}px + env(safe-area-inset-bottom))` }}>
    <header className="flex items-center gap-3 px-4 pt-4 pb-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-[28px] leading-9 font-medium">{title}</h1>
        {detail && <p className="text-[15px] leading-5 text-[#6f6f6f]">{detail}</p>}
      </div>
      {aside}
    </header>
    {children}
  </div>
);
/** A section that isn't open yet, in a customer demo (lib/moncafe/demoLock). */
export const BuildingNext = ({ title, aside }: { title: string; aside?: ReactNode }) => (
  <Page title={title} aside={aside}>
    <div className="px-4"><section className={staff.now}><NowText title={NEXT} detail="For now, I count the stock and get the order ready." art={<Art name="korefi-chef" size={96} />} /></section></div>
  </Page>
);
export const LockedChat = ({ name, art }: { name: string; art?: ArtName }) => <div className="opacity-60"><ChatRow name={name} art={art} said={NEXT} unread={0} /></div>;
export const Heading = ({ children, aside }: { children: ReactNode; aside?: string }) => (
  <div className="mt-3 flex items-baseline justify-between gap-3">
    <h2 className="text-[17px] leading-[22px] font-medium">{children}</h2>
    {aside && <span className="text-[14px] text-[#6f6f6f]">{aside}</span>}
  </div>
);
export const NowText = ({ now, title, detail, day, art }: { now?: boolean; title: string; detail: string; /** The day it’s for. */ day?: string; art: ReactNode }) => (
  <div className="flex items-center gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {now && <p className="text-[13px] font-medium text-[#b84a06]">Now</p>}
      <h2 className="text-[22px] leading-[29px] font-medium">{title}</h2>
      <p className="text-[15px] leading-5 text-[#6f6f6f]">{detail}</p>
      {day && <p className="mt-0.5 flex items-center gap-1.5 text-[15px] leading-5 font-medium"><CalendarDays size={16} strokeWidth={1.75} aria-hidden />{day}</p>}
    </div>
    {art}
  </div>
);

/** Ask KoreFi anything: common questions, typing, or a voice note. The answer comes in a chat. */
export function AskSheet({ state: s, ...more }: { state: StaffState; onSend: Pick<Send, "text" | "voice">; onClose: () => void }) {
  const often = s.day === "new" ? ["When is my first shift?", "How do I open the shop?", "What if I’m sick or late?"] : ["When is my next shift?", "Can I have a day off?", "What if I’m sick or late?"];
  return <Asking detail="Your shifts, a day off, or how we do things here" often={often} {...more} />;
}
export function Asking({ detail, often, onSend, onClose }: { detail: string; /** Common questions. */ often: string[]; onSend: Pick<Send, "text" | "voice">; onClose: () => void }) {
  return (
    <Sheet title="Ask KoreFi" detail={detail} onClose={onClose}>
      <div className={css.rows}>{often.map((q) => <Row key={q} title={q} onClick={() => onSend.text(q)} />)}</div>
      <Composer placeholder="Ask anything" onSend={{ ...onSend, photo: () => {} }} simple />
    </Sheet>
  );
}

/** Above every tab while a manager looks at the staff app: the way back. The page below starts under it (--top). */
export const ManagerLooking = ({ onBack }: { onBack: () => void }) => (
  <div className="flex items-center gap-3 border-b border-[#ffdcc2] bg-[#fff8f2] pr-2 pb-2 pl-4" style={{ paddingTop: "calc(env(safe-area-inset-top) + 8px)" }}>
    <p className="flex-1 text-[15px] leading-5">You’re looking at the staff app</p>
    <button type="button" className={staff.practice} onClick={onBack}>Manager view</button>
  </div>
);

// ───────── Today ─────────

/** Milk comes by 9 AM. Checked every minute, so a screen left open doesn't go stale. */
const pastNine = () => new Date().getHours() >= 9;
function useMilkLate() {
  const [late, setLate] = useState(pastNine);
  useEffect(() => {
    const t = setInterval(() => setLate(pastNine()), 60_000);
    return () => clearInterval(t);
  }, []);
  return late;
}

/** What each thing to do is called, and where it's answered. */
function about(s: StaffState, t: Task, milkLate: boolean): { chat: ChatId; title: string; detail: string; go: string; done: string; art: "shifts-full" | "inventory-full" } {
  switch (t.id) {
    case "count":
      return { chat: "stock", title: "Count the stock", detail: `${STOCK_NAMES.length} items`, go: "Type the count", done: "Stock counted", art: "inventory-full" };
    case "delivery":
      return { chat: "deliveries", title: "Milk delivery", detail: milkLate ? "Late. It was due by 9 AM" : "Due by 9 AM", go: "Check it", done: "Milk delivery checked", art: "inventory-full" };
    case "buy":
      return { chat: "deliveries", title: "Buy espresso beans", detail: openAsk(s, "deliveries")?.ask === "bought" ? "1 bag. Tell me when it’s on the shelf" : "1 bag, before Wednesday", go: "Answer KoreFi", done: "Espresso beans", art: "inventory-full" };
    case "checklist": {
      const list = s.chats.shifts.findLast((m) => m.tasks)?.tasks ?? [];
      return { chat: "shifts", title: "Open the shop", detail: `${list.filter((x) => x.done).length} of ${list.length} ticked off`, go: "See the checklist", done: "Shop opened", art: "shifts-full" };
    }
    case "cover":
      return { chat: "shifts", title: "Can you cover a shift?", detail: "Omar is sick", go: "Answer KoreFi", done: "Cover for Omar", art: "shifts-full" };
    case "week":
      return { chat: "shifts", title: "Next week’s shifts", detail: `4 shifts, starting ${weekday(s.week[0].date)}`, go: "Answer KoreFi", done: "Next week’s shifts", art: "shifts-full" };
  }
}

const CountBy = ({ onVoice, onCall }: { onVoice: () => void; onCall: () => void }) => (
  <div className="mt-4 flex gap-2">
    <Button kind="glass" className="!px-2" onClick={onVoice}><Mic size={20} strokeWidth={1.75} aria-hidden /> Voice note</Button>
    <Button kind="orange" className="!px-2" onClick={onCall}><Phone size={20} strokeWidth={1.75} aria-hidden /> Call KoreFi</Button>
  </div>
);

export function Today({ state: s, onOpen, onCall, onStart, onAsk, onShifts }: { state: StaffState; onShifts: () => void; /** Begins a stock count, by voice note or call. Neither: only makes it the next thing to do. */ onStart: (how?: "voice" | "call") => void; onOpen: (c: ChatId, record?: boolean) => void; onCall: () => void; onAsk: (q: string) => void }) {
  const locked = useDemoLock();
  // Only the count, while the rest isn’t open.
  const tasks = locked ? s.tasks.filter((t) => t.id === "count") : s.tasks;
  const now = locked ? tasks.findLast((t) => !t.done) : due(s);
  const milkLate = useMilkLate();
  const next = nextShift(s);
  const rest = tasks.filter((t) => !t.done && t !== now);
  const done = tasks.filter((t) => t.done);
  const when = weekday(next.date);
  const tomorrow = new Date(`${s.date}T00:00:00Z`).getTime() + 86_400_000 === new Date(`${next.date}T00:00:00Z`).getTime();
  const toShare = now?.id === "count" && ["final", "count"].includes(openAsk(s, "stock")?.ask ?? "");
  const a = now && about(s, now, milkLate);
  const list = s.chats.shifts.findLast((m) => m.tasks)?.tasks ?? [];
  const head =
    now && a ? [toShare ? (openAsk(s, "stock")?.ask === "final" ? "Check your count" : "Share your count") : a.title, toShare ? "Your manager can’t see it yet" : now.id === "count" ? `${a.detail}. ${dailyCount(s.date)}` : a.detail]
    : locked ? (done.length ? ["Stock counted", "Your manager can see it"] : ["Count the stock", `${STOCK_NAMES.length} items. ${dailyCount(s.date)}`])
    : s.day === "over" ? ["All done for today", `See you ${tomorrow ? "tomorrow" : `on ${when}`}, ${first(s)}.`]
    : s.day === "sick" ? ["You’re off today", s.today.by ? `${s.today.by.split(" ")[0]} is working your shift. Rest up.` : "I’m finding cover for your shift. Rest up."]
    : ["Nothing to do yet", s.day === "new" ? "I’ll ask about next week’s shifts later today." : "I’ll tell you when something comes up."];
  const place = s.day === "new" ? `Barista, ${s.outlet}` : s.day === "on" ? `On shift until ${s.today.to}, ${s.outlet}` : s.outlet;
  return (
    <>
      <Page title={s.day === "new" && !locked ? `Welcome, ${first(s)}` : `Hi ${first(s)}`} detail={place}>
        <div className="flex flex-col gap-3 px-4">
          <ToDo done={done.length} total={locked ? Math.max(1, tasks.length) : tasks.length} label={now || (locked && !done.length) ? "Next" : ""} title={head[0]} detail={head[1]}>
            {now && a ? (
              now.id === "count" && !toShare ? (
                <CountBy onVoice={() => onOpen("stock", true)} onCall={onCall} />
              ) : (
                <Button kind="orange" className="mt-4" onClick={() => onOpen(a.chat)}>{toShare ? "See the count" : a.go}</Button>
              )
            ) : (
              locked && (done.length ? <Button kind="glass" className="mt-4" onClick={() => onStart()}>Count again</Button> : <CountBy onVoice={() => onStart("voice")} onCall={() => onStart("call")} />)
            )}
          </ToDo>
          <Tiles>
            {locked ? (
              <><LockedTile title="Deliveries" /><LockedTile title="Checklist" /><LockedTile title="Shifts" /><LockedTile title="Requests" /></>
            ) : (
              <>
                <Tile title="Checklist" label="Opening" value={list.length ? `${list.filter((x) => x.done).length} of ${list.length} done` : "Not yet"} onOpen={list.length ? () => onOpen("shifts") : undefined}><span className="flex h-10 items-center gap-1.5" aria-hidden>{list.map((x, i) => <span key={i} className="h-5 max-w-3 flex-1 rounded" style={{ background: x.done ? "#d9a878" : "#f4e6db" }} />)}</span></Tile>
                <Tile title="Shifts" label={tomorrow ? "Next one, tomorrow" : `Next one, ${when}`} value={hoursText(next)} onOpen={onShifts}><WeekBars on={shifts(s).filter((x) => mondayOf(x.date) === mondayOf(next.date) && (x.state === "on" || x.state === "asked")).map((x) => dayIndex(x.date))} /></Tile>
              </>
            )}
          </Tiles>
          {s.day === "new" && !locked && (
            <>
              <Heading>Try asking me</Heading>
              <div className={staff.list}>
                {["When is my first shift?", "How do I open the shop?", "What if I’m sick or late?"].map((q) => <Row key={q} title={q} onClick={() => onAsk(q)} />)}
              </div>
            </>
          )}
          {!locked && (s.day === "on" || !!rest.length) && (
            <>
              <Heading>{s.day === "over" ? "Still to answer" : "Coming up"}</Heading>
              <div className={staff.plain}>
                {rest.map((t) => {
                  const x = about(s, t, milkLate);
                  return <Row key={t.id} title={x.title} detail={t.id === "count" ? `${dailyCount(s.date)}, ${x.detail}` : x.detail} onClick={() => onOpen(x.chat)} />;
                })}
                {s.day === "on" && !milkLate && !s.tasks.some((t) => t.id === "delivery") && <Row title="Milk delivery" detail="Check it when it arrives" value="By 9 AM" />}
                {s.day === "on" && <Row title="Your next shift" detail={tomorrow ? "Tomorrow" : when} value={hoursText(next)} />}
              </div>
            </>
          )}
          {!!done.length && (
            <>
              <Heading>Done today</Heading>
              <div className={staff.plain}>
                {done.map((t) => (
                  <div key={t.id} className="flex min-h-[60px] items-center gap-3 py-2.5">
                    <span className="flex flex-1 flex-col gap-0.5">
                      <span className="text-[15px] leading-[1.4] font-medium">{about(s, t, milkLate).done}</span>
                      <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{t.note}</span>
                    </span>
                    <Check size={18} className="shrink-0 text-[#f76808]" aria-label="Done" />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </Page>
    </>
  );
}

/** Starts the things that happen in a real day, one at a time. */
export function PracticeSheet({ outlet, beforeRestart, onManager, onPick, onRestart, onClose }: { outlet: string; beforeRestart: () => Promise<void>; onManager?: () => void; onPick: (m: MomentId) => void; onRestart: () => void; onClose: () => void }) {
  return (
    <Sheet title="Practice" detail="Pick what happens next. Only a stock count you share is saved, for the manager view. Nobody is messaged. Starting again also clears that count and empties the Google Sheet." onClose={onClose}>
      <div className={css.rows}>
        {MOMENTS.map((m) => <Row key={m.id} title={m.title} detail={m.detail} onClick={() => onPick(m.id)} />)}
        {onManager && <Row title="Manager view" detail="A manager’s day: shifts, requests, stock and orders" onClick={onManager} />}
      </div>
      <ClearStock outlets={[outlet]} before={beforeRestart} onCleared={onRestart}>Start again from the first day</ClearStock>
    </Sheet>
  );
}

// ───────── Shifts ─────────

const hours = (list: Shift[]) => {
  const h = list.reduce((n, x) => n + x.hours, 0);
  return list.length ? `${list.length} ${list.length === 1 ? "shift" : "shifts"}, ${h} hours.` : "No shifts.";
};
export function Shifts({ state: s, onSay, onDayOff }: { state: StaffState; onSay: (text: string) => void; onDayOff: () => void }) {
  const thisWeek = mondayOf(s.date);
  const all = shifts(s);
  const weeks = [all.filter((x) => mondayOf(x.date) === thisWeek), all.filter((x) => mondayOf(x.date) !== thisWeek)];
  const [week, setWeek] = useState(() => (s.week.some((x) => x.state !== "asked") ? 1 : 0));
  const [open, setOpen] = useState<Shift | null>(null);
  const on = weeks[week].filter((x) => x.state === "on" || x.state === "asked");
  const gone = weeks[week].filter((x) => x.state === "finding" || x.state === "covered");
  const monday = week ? mondayOf(s.week[0].date) : thisWeek;
  const off = s.off.filter((d) => mondayOf(d) === monday);
  const asked = s.tasks.some((t) => t.id === "week");
  const hidden = week === 1 && !asked && on.every((x) => x.state === "asked");
  return (
    <>
      <Page title={weekOf(monday)} detail={hidden ? "Not ready yet." : hours(on)} room={172}>
        <div className="flex flex-col gap-3 px-4">
          <div className={staff.switch} role="group" aria-label="Week">
            {["This week", "Next week"].map((w, i) => <button key={w} type="button" aria-pressed={week === i} onClick={() => setWeek(i)}>{w}</button>)}
          </div>
          {hidden ? (
            <p className="py-6 text-center text-[16px] text-[#6f6f6f]">I’ll ask you about next week’s shifts first.</p>
          ) : (
            !!on.length && (
              <Block title="You’re on">
                {on.map((x) => (
                  <button key={x.date} type="button" className="flex w-full items-center gap-3 py-2.5" onClick={() => setOpen(x)}>
                    <ShiftLine shift={x} detail={`Barista, ${x.hours} hours`} />
                    {x.state === "asked" && <span className="text-[15px] text-[#b84a06]">Not answered</span>}
                    <ChevronRight size={18} className="shrink-0 text-[#6f6f6f]" aria-hidden />
                  </button>
                ))}
              </Block>
            )
          )}
          {!hidden && !!gone.length && (
            <Block title="Covered">
              {gone.map((x) => <div key={x.date} className="flex items-center gap-3 py-2.5"><ShiftLine shift={x} detail={x.by ? `${x.by} is working this one` : "Finding someone to work it"} /></div>)}
            </Block>
          )}
          {!!off.length && (
            <Block title="Days off">
              {off.map((d) => <p key={d} className="py-3.5 text-[15px] font-medium">{weekday(d)}, {dayOfMonth(d)}</p>)}
            </Block>
          )}
        </div>
      </Page>
      <div className={staff.over}><Button kind="glass" onClick={onDayOff}>Ask for a day off</Button></div>
      {open && (
        <Sheet title={open.date === s.date ? "Today" : weekday(open.date)} detail={`${hoursText(open)}, ${open.hours} hours. Barista, ${s.outlet}.`} onClose={() => setOpen(null)}>
          {open.date === s.date && s.day !== "over" && <Button kind="dark" onClick={() => onSay("I’m running late")}>I’m running late</Button>}
          <Button kind="glass" onClick={() => onSay(open.date === s.date ? "I can’t work today" : cantText(open.date))}>I can’t work this one</Button>
        </Sheet>
      )}
    </>
  );
}
export const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={css.card}>
    <h2 className="border-b border-[#e9e5e2] pb-3 text-[18px] leading-[1.3] font-medium text-[#1f1c1a]">{title}</h2>
    <div className={css.rows}>{children}</div>
  </section>
);

export function DayOffSheet({ from, onPick, onClose }: { from: string; onPick: (iso: string) => void; onClose: () => void }) {
  const [day, setDay] = useState("");
  return (
    <Sheet title="Ask for a day off" detail="I’ll check your shifts, then ask Marcus." onClose={onClose}>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">
        Which day?
        <input type="date" value={day} min={from} onChange={(e) => setDay(e.target.value)} className={staff.field} />
      </label>
      <Button kind="dark" disabled={!day || day < from} onClick={() => onPick(day)}>Ask</Button>
    </Sheet>
  );
}

// ───────── Chats ─────────

/** One chat in the list. No `art`: a group of people. */
export const ChatRow = ({ name, art, said, at, unread: n, onOpen }: { name: string; art?: ArtName; said: string; at?: number; unread: number; /** None: it can’t be opened yet. */ onOpen?: () => void }) => (
  <button type="button" disabled={!onOpen} onClick={onOpen} className="flex w-full items-center gap-3 py-3 text-left">
    <span className="grid size-[52px] shrink-0 place-items-center overflow-hidden rounded-full border border-[#e9e5e2] bg-[#f4f0ed]">
      {art ? <Art name={art} size={46} /> : <span className={staff.tab} style={{ flex: "none" }}><TabIcon name="users" /></span>}
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center gap-2">
        <span className="flex-1 truncate text-[16px] font-medium">{name}</span>
        <span className="text-[13px] text-[#6f6f6f]">{at && clock(at)}</span>
      </span>
      <span className="flex items-center gap-2">
        <span className={`flex-1 truncate text-[15px] ${n ? "text-[#171717]" : "text-[#6f6f6f]"}`}>{said}</span>
        {!!n && <span className={staff.badge} aria-label={`${n} unread`}>{n}</span>}
      </span>
    </span>
  </button>
);
export function Chats({ state: s, onOpen }: { state: StaffState; onOpen: (c: ChatId) => void }) {
  const locked = useDemoLock();
  const last = (c: ChatId) => s.chats[c].at(-1);
  const ids = (Object.keys(CHATS) as ChatId[]).filter((c) => !locked || c === "stock").sort((a, b) => (last(b)?.at ?? 0) - (last(a)?.at ?? 0));
  return (
    <Page title="Chats" detail={s.outlet}>
      <div className="px-4">
        {ids.map((c) => {
          const m = last(c);
          const n = unread(s, c);
          const said = m?.text?.split("\n")[0] ?? (m?.voice != null ? "Voice note" : m?.call != null ? "Voice call" : m?.photo ? "Photo" : "");
          return <ChatRow key={c} name={chatName(s, c)} art={c === "team" ? undefined : c === "shifts" ? "shifts-small" : "inventory-small"} said={`${c === "team" && m && m.who !== "korefi" ? `${m.who === "you" ? "You" : m.who}: ` : ""}${said}`} at={m?.at} unread={n} onOpen={() => onOpen(c)} />;
        })}
        {locked && (Object.keys(CHATS) as ChatId[]).filter((c) => c !== "stock").map((c) => <LockedChat key={c} name={chatName(s, c)} art={c === "team" ? undefined : c === "shifts" ? "shifts-small" : "inventory-small"} />)}
      </div>
    </Page>
  );
}

// ───────── You ─────────

export function You({ state: s, me, alerts, voice, problem, install, onAlerts, onShifts, onHelp, onVoice, onPractice, onSignOut }: { state: StaffState; me: Me | null; alerts: string; voice: VoiceId; problem: string; install: ReactNode; onAlerts: () => void; onShifts: () => void; onHelp: () => void; onVoice: () => void; onPractice: () => void; onSignOut: () => void }) {
  const locked = useDemoLock();
  const [login, setLogin] = useState(false);
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <Page title={first(s)} detail={`Barista, ${s.outlet}`} room={me?.gate ? 180 : 100}>
        <div className={`${staff.plain} px-4`}>
          <Row icon={Bell} title="Alerts" detail={alerts} onClick={onAlerts} />
          <Row icon={CalendarClock} title="My shifts" detail={locked ? NEXT : weekOf(s.week.some((x) => x.state !== "asked") ? s.week[0].date : s.date)} onClick={locked ? undefined : onShifts} />
          <Row icon={UserRound} title="Name and password" detail={me?.email || "Practice, not signed in"} onClick={() => setLogin(true)} />
          <Row icon={Volume2} title="KoreFi’s voice" detail={voiceName(voice)} onClick={onVoice} />
          {!locked && <Row icon={ClipboardList} title="Practice" detail="Pick what happens next" onClick={onPractice} />}
          {!locked && <Row icon={MessageCircle} title="Help" detail="Ask KoreFi" onClick={onHelp} />}
        </div>
        <div className="flex flex-col gap-3 px-4 pt-4">
          {install}
          {problem && <Notice title={problem} />}
        </div>
      </Page>
      {me?.gate && <div className={staff.over}><Button kind="glass" onClick={() => setLeaving(true)}>Sign out</Button></div>}
      {login && (
        <Sheet title={me?.name || s.person} detail={me?.email || undefined} onClose={() => setLogin(false)}>
          <p className="text-[16px]">Your manager can change your name. To change your password, get a link by email.</p>
          <a href="/forgot" className={`${css.button} ${css.glass}`}>Get a new password link</a>
        </Sheet>
      )}
      {leaving && (
        <Sheet title="Sign out of KoreFi?" detail="You won’t get alerts about shifts or counts until you sign in again." onClose={() => setLeaving(false)}>
          <Button kind="dark" onClick={() => setLeaving(false)}>Stay</Button>
          <Button kind="glass" onClick={onSignOut}>Sign out</Button>
        </Sheet>
      )}
    </>
  );
}

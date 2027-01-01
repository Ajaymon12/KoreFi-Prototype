"use client";
// The real schedule on a manager's phone: what the Schedule agent planned, who can't work, and what staff asked for, at
// their outlets only. Taps here message real staff, so each one is asked about first. The practice day has its own
// screens in ManagerApp.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Phone } from "lucide-react";
import { hoursAt, refOf, roleOf, sameRef, type Gap, type ManagerShiftAction, type ManagerShifts, type PhoneWeek, type SeenShift } from "@/lib/moncafe/managerShifts";
import { firstName } from "@/lib/moncafe/managerPractice";
import { timeText } from "@/lib/moncafe/knowledge";
import { namesText } from "@/lib/moncafe/people";
import { dayOfMonth, weekday } from "@/lib/moncafe/staffPractice";
import { Button, css, Notice, RoundButton, Row, Sheet } from "./phoneParts";
import { Art, type ArtName, DateTile, staff } from "./staffParts";
import { Block, NowText, Page } from "./StaffTabs";

const EVERY = 30_000;
const URL_ = "/api/moncafe/manager/shifts";
type Got = Partial<ManagerShifts> & { error?: string };
export type Shifts = { view: ManagerShifts | null; problem: string; act: (a: ManagerShiftAction) => Promise<string> };

/** Looks again every half minute while the app is on screen, and after each tap. `on`: someone is signed in. */
export function useShifts(on: boolean): Shifts {
  const [view, setView] = useState<ManagerShifts | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch(URL_, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
      const r = (await res?.json().catch(() => null)) as Got | null;
      if (!live) return;
      if (res?.ok && r?.weeks) setView(r as ManagerShifts);
      setProblem(res?.ok ? "" : res && res.status < 500 && r?.error ? r.error : "Couldn’t load the schedule. Trying again.");
    };
    void load();
    const t = setInterval(load, EVERY);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [on]);
  const act = useCallback(async (a: ManagerShiftAction) => {
    const res = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a), signal: AbortSignal.timeout(a.do === "build" ? 65_000 : 30_000) }).catch(() => null);
    const r = (await res?.json().catch(() => null)) as { text?: string; view?: ManagerShifts; error?: string } | null;
    if (!res) throw new Error("Check your connection, then look at the schedule before you try again.");
    if (!res.ok || !r?.text) throw new Error(res.status < 500 && r?.error ? r.error : "That didn’t go through. Look at the schedule before you try again.");
    if (r.view) setView(r.view);
    return r.text;
  }, []);
  return { view, problem, act };
}

// ───────── Pieces both days use ─────────

export const Muted = ({ children }: { children: ReactNode }) => <p className="text-[15px] leading-5 text-[#6f6f6f]">{children}</p>;
/** A screen on top of the tabs: back, a title, and what to do pinned at the bottom. */
export const Screen = ({ title, detail, onBack, actions, children }: { title: string; detail?: string; onBack: () => void; actions?: ReactNode; children: ReactNode }) => (
  <>
    <div className={`${staff.scroll} ${staff.page}`} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: actions ? 190 : 32 }}>
      <div className="px-4 pt-3"><RoundButton aria-label="Back" onClick={onBack}><ChevronLeft size={22} /></RoundButton></div>
      <header className="px-4 pt-3 pb-3">
        <h1 className="text-[28px] leading-9 font-medium">{title}</h1>
        {detail && <Muted>{detail}</Muted>}
      </header>
      <div className="flex flex-col gap-3 px-4">{children}</div>
    </div>
    {actions && <div className={`${staff.over} flex flex-col gap-2`} style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>{actions}</div>}
  </>
);
export const Nothing = ({ title, detail, art = "korefi-chef" }: { title: string; detail: string; art?: ArtName }) => <section className={staff.now}><NowText title={title} detail={detail} art={<Art name={art} size={96} />} /></section>;
/** What was decided, where the buttons were. */
export const Done = ({ children }: { children: ReactNode }) => <p role="status" className="flex min-h-12 items-center justify-center gap-2 text-center text-[16px] font-medium"><Check size={20} className="shrink-0 text-[#d9610f]" aria-hidden />{children}</p>;

/** Runs one tap at a time, and keeps what came of it. */
function useTap(act: Shifts["act"]) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");
  const run = async (a: ManagerShiftAction) => {
    setBusy(true);
    setProblem("");
    setSaid("");
    try {
      setSaid(await act(a));
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  return { busy, run, note: problem ? <Notice title={problem} /> : said ? <Done>{said}</Done> : null };
}
/** Asks before anything is sent. */
type Sure = { title: string; detail: string; yes: string; a: ManagerShiftAction };
const SureSheet = ({ sure, onYes, onClose }: { sure: Sure; onYes: (a: ManagerShiftAction) => void; onClose: () => void }) => (
  <Sheet title={sure.title} detail={sure.detail} onClose={onClose}>
    <Button kind="orange" onClick={() => (onClose(), onYes(sure.a))}>{sure.yes}</Button>
    <Button kind="glass" onClick={onClose}>Not now</Button>
  </Sheet>
);
const dayText = (iso: string) => `${weekday(iso)}, ${dayOfMonth(iso)}`;

/** One line with its day in front. */
function DayRow({ date, title, detail, value, hot, onClick }: { date: string; title: string; detail: string; value?: string; hot?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <DateTile date={date} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="text-[15px] leading-normal font-medium">{title}</span>
        <span className="text-[13px] leading-normal text-[#6f6f6f]">{detail}</span>
      </span>
      {value && <span className={`shrink-0 text-[15px] ${hot ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{value}</span>}
      {onClick && <ChevronRight size={18} className="shrink-0 text-[#6f6f6f]" aria-hidden />}
    </>
  );
  const cls = "flex min-h-[60px] w-full items-center gap-3 py-2.5";
  return onClick ? <button type="button" className={cls} onClick={onClick}>{body}</button> : <div className={cls}>{body}</div>;
}
const gapValue = (g: Gap) => ({ open: "Nobody", asked: `Asked ${firstName(g.asking ?? "")}`, call: `Call ${firstName(g.asking ?? "")}`, mine: "With you" })[g.state];

// ───────── The tab ─────────

const NAMES = { this: "This week", next: "Next week", later: "" };
export function RealShifts({ s, aside, onOutlet, onGap, onAsks, onInvite, onFull, onPractice }: { s: Shifts; aside: ReactNode; onOutlet: (week: string, outlet: string) => void; onGap: (g: Gap) => void; onAsks: () => void; onInvite: (week: string) => void; onFull: () => void; onPractice: () => void }) {
  const [picked, setPicked] = useState("");
  const v = s.view;
  const w = v?.weeks.find((x) => x.start === picked) ?? v?.weeks[0];
  if (!v || !w)
    return (
      <Page title="Shifts" aside={aside}>
        <div className="flex flex-col gap-3 px-4">
          {s.problem ? <Notice title={s.problem} /> : !v ? <Muted>Loading your schedule</Muted> : <Nothing title="No schedule yet" detail={`${v.last ? `The last one was ${v.last}. ` : ""}Shifts show here once the Schedule agent has planned a week.`} art="shifts-full" />}
          {v && <Button kind="orange" onClick={onFull}>Open the full workspace</Button>}
          {v && <Button kind="glass" onClick={onPractice}>Try it in Practice</Button>}
        </div>
      </Page>
    );
  const gaps = v.gaps.filter((g) => g.week === w.start);
  const lates = w.when === "this" ? v.lates.filter((l) => l.state !== "here" && l.state !== "out") : [];
  const total = w.outlets.reduce((n, o) => n + o.shifts, 0);
  return (
    <>
      <Page title={w.label} detail={`${total} shifts, ${gaps.length ? `${gaps.length} with nobody` : "all filled"}`} aside={aside} room={w.toInvite.length ? 172 : 100}>
        <div className="flex flex-col gap-3 px-4">
          {s.problem && <Notice title={s.problem} />}
          {v.weeks.length > 1 && (
            <div className={staff.switch} role="group" aria-label="Week">
              {v.weeks.map((x) => <button key={x.start} type="button" aria-pressed={x === w} onClick={() => setPicked(x.start)}>{NAMES[x.when] || x.label}</button>)}
            </div>
          )}
          {!v.canSend && <Notice title="KoreFi can’t message staff yet" detail="Connect Telegram in the full workspace. Until then you can only look." />}
          {!!lates.length && <Block title="Not in yet">{lates.map((l) => <Row key={l.person + l.start} title={l.person} detail={`${l.outlet}, started at ${timeText(l.start)}`} value={l.state === "eta" ? `About ${l.eta} min` : l.state === "called" ? "Called" : "Messaged"} muted />)}</Block>}
          {!!v.asks.length && <Block title="Requests"><Row title={`${v.asks.length} to answer`} detail={`From ${namesText([...new Set(v.asks.map((a) => firstName(a.from)))])}`} onClick={onAsks} /></Block>}
          {!!gaps.length && <Block title="Nobody on these">{gaps.map((g) => <DayRow key={Object.values(g.shift).join()} date={g.shift.date} title={hoursAt(g)} detail={`${roleOf(g.shift)}, ${g.shift.outlet}${g.shift.person ? `. ${firstName(g.shift.person)} can’t work` : ""}`} value={gapValue(g)} hot={g.state === "open" || g.state === "call"} onClick={() => onGap(g)} />)}</Block>}
          <Block title={w.outlets.length > 1 ? "Outlets" : "Your outlet"}>
            {w.outlets.map((o) => <Row key={o.name} title={o.name} detail={o.waiting || o.confirmed ? `${o.confirmed} said yes, ${o.waiting} not answered` : "Not sent to staff yet"} value={`${o.shifts - o.open - o.out} of ${o.shifts}`} muted={!(o.open + o.out)} onClick={() => onOutlet(w.start, o.name)} />)}
          </Block>
        </div>
      </Page>
      {!!w.toInvite.length && <div className={staff.over}><Button kind="orange" onClick={() => onInvite(w.start)}>Check and invite staff</Button></div>}
    </>
  );
}

// ───────── Screens on top ─────────

const Gone = ({ title, onBack }: { title: string; onBack: () => void }) => <Screen title={title} detail="The schedule has changed since." onBack={onBack}><Nothing title="Nothing to do here" detail="It’s already sorted, or the week was planned again." /></Screen>;

/** Someone can't work, or nobody is on it: who can take it. */
export function GapScreen({ s, gap, onBack }: { s: Shifts; gap: Gap; onBack: () => void }) {
  const { busy, run, note } = useTap(s.act);
  const [sure, setSure] = useState<Sure | null>(null);
  const v = s.view!;
  const g = v.gaps.find((x) => x.week === gap.week && sameRef(x.shift, gap.shift));
  const who = gap.shift.person;
  const title = who ? `${firstName(who)} can’t work` : "Nobody is on this shift";
  const detail = `${gap.shift.outlet}. ${dayText(gap.shift.date)}, ${hoursAt(gap)}, ${roleOf(gap.shift).toLowerCase()}`;
  if (!g) return note ? <Screen title={title} detail={detail} onBack={onBack} actions={note}><Nothing title="This shift is filled" detail="I’ll tell you if anything changes." /></Screen> : <Gone title={title} onBack={onBack} />;
  const base = { week: g.week, shift: refOf(g.shift) };
  const asking = g.asking && firstName(g.asking);
  return (
    <Screen
      title={g.state === "call" ? `${asking} hasn’t answered` : title}
      detail={detail}
      onBack={onBack}
      actions={
        <>
          {note}
          {g.state === "asked" && !note && <Done>Waiting for {asking}</Done>}
          {g.state === "mine" && !note && <Done>You’re sorting this one out</Done>}
          {g.state === "call" && (
            <>
              {g.phone && <a href={`tel:${g.phone.replace(/[^\d+]/g, "")}`} className={`${css.button} ${css.orange}`}><Phone size={20} strokeWidth={1.75} aria-hidden /> Call {asking}</a>}
              <div className="flex gap-2 [&>*]:flex-1">
                <Button kind="glass" disabled={busy || !v.canSend} onClick={() => void run({ do: "next", ...base })}>{asking} can’t</Button>
                <Button kind="glass" disabled={busy || !v.canSend} onClick={() => void run({ do: "covered", ...base })}>{asking} said yes</Button>
              </div>
            </>
          )}
          {g.state === "open" && who && <Button kind="glass" disabled={busy || !v.canSend} onClick={() => void run({ do: "mine", ...base })}>I’ll sort it out myself</Button>}
        </>
      }
    >
      {!v.canSend && <Notice title="KoreFi can’t message staff yet" detail="Connect Telegram in the full workspace." />}
      {g.state === "open" && (
        <Block title="Who can take it">
          {g.options.map((o) => {
            const first = firstName(o.name);
            return <Row key={o.name} title={o.name} detail={`${o.outlet === g.shift.outlet ? `${o.hours} hours this week` : `From ${o.outlet}, ${o.hours} hours this week`}${o.said ? `. Has ${o.said}` : ""}`} onClick={busy || !v.canSend ? undefined : () => setSure(o.ask ? { title: `Ask ${first} to take it?`, detail: `KoreFi messages ${first} now. ${first} can say no, and I’ll tell you.`, yes: `Yes, ask ${first}`, a: { do: "take", ...base, name: o.name } } : { title: `Give it to ${first}?`, detail: o.telegram ? `${first} sees it with the rest of their shifts.` : `${first} isn’t on Telegram, so please tell them yourself.`, yes: `Yes, give it to ${first}`, a: { do: "take", ...base, name: o.name } })} />;
          })}
          {!g.options.length && <p className="py-3 text-[15px] text-[#6f6f6f]">Nobody is free for this shift within the rules on hours and rest.</p>}
        </Block>
      )}
      {(g.state === "asked" || g.state === "mine") && <Nothing title={g.state === "asked" ? `I’ve asked ${asking}` : "It’s with you"} detail={g.state === "asked" ? "If the answer is no, the other names come back here." : "I’ve stopped looking for cover."} art="shifts-full" />}
      {sure && <SureSheet sure={sure} onYes={(a) => void run(a)} onClose={() => setSure(null)} />}
    </Screen>
  );
}

const status = (x: SeenShift) => (!x.person ? "" : x.status === "out" ? "Can’t work" : x.asked ? `Asked ${firstName(x.asked)}` : x.status === "confirmed" ? "Said yes" : x.status === "waiting" ? "No answer yet" : "Not sent yet");
/** One outlet's week, day by day from today. */
export function OutletScreen({ s, week, outlet, today, onGap, onBack }: { s: Shifts; week: string; outlet: string; today: string; onGap: (g: Gap) => void; onBack: () => void }) {
  const { busy, run, note } = useTap(s.act);
  const [open, setOpen] = useState<SeenShift | null>(null);
  const w = s.view!.weeks.find((x) => x.start === week);
  if (!w) return <Gone title={outlet} onBack={onBack} />;
  const here = w.shifts.filter((x) => x.outlet === outlet && x.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  return (
    <Screen title={outlet} detail={w.label} onBack={onBack} actions={note ?? undefined}>
      {[...new Set(here.map((x) => x.date))].map((d) => (
        <Block key={d} title={d === today ? "Today" : dayText(d)}>
          {here.filter((x) => x.date === d).map((x, i) => {
            const g = s.view!.gaps.find((y) => y.week === week && sameRef(y.shift, x));
            const can = g ? () => onGap(g) : x.person && x.status !== "out" && !x.asked && s.view!.canSend && !busy ? () => setOpen(x) : undefined;
            return <Row key={i} title={x.person ?? "Nobody"} detail={`${roleOf(x)}, ${hoursAt(x)}${x.coverFor ? `. Covering for ${firstName(x.coverFor)}` : ""}`} value={g ? gapValue(g) : status(x)} muted={!g || g.state === "asked" || g.state === "mine"} onClick={can} />;
          })}
        </Block>
      ))}
      {!here.length && <Nothing title="No shifts left" detail="This week is over here." />}
      {open && (
        <Sheet title={open.person!} detail={`${dayText(open.date)}, ${hoursAt(open)}. ${roleOf(open)}, ${outlet}.`} onClose={() => setOpen(null)}>
          <Muted>If {firstName(open.person!)} can’t work, I’ll show you who can cover. Nobody else is messaged until you choose.</Muted>
          <Button kind="glass" onClick={() => (setOpen(null), void run({ do: "out", week, shift: refOf(open) }))}>{firstName(open.person!)} can’t work this one</Button>
        </Sheet>
      )}
    </Screen>
  );
}

export function AsksScreen({ s, onBack }: { s: Shifts; onBack: () => void }) {
  const { busy, run, note } = useTap(s.act);
  const { asks, canSend } = s.view!;
  return (
    <Screen title="Requests" detail={asks.length ? "I tell them as soon as you answer." : "All answered."} onBack={onBack} actions={note ?? undefined}>
      {!canSend && <Notice title="KoreFi can’t message staff yet" detail="Connect Telegram in the full workspace." />}
      {asks.map((r) => {
        const what = r.kind === "swap" ? "Swap a shift" : "Day off";
        const hours = r.start != null && r.end != null ? hoursAt({ start: r.start, end: r.end }) : "";
        const answer = (yes: boolean) => void run({ do: "answer", kind: r.kind, id: r.id, yes });
        return (
          <section key={r.kind + r.id} className={`${staff.now} flex flex-col gap-3`}>
            <div className="flex items-center gap-3">
              <DateTile date={r.date} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h2 className="text-[18px] leading-6 font-medium">{what}</h2>
                <p className="text-[15px] leading-5">{r.from}, {r.outlet}</p>
                <Muted>{r.kind === "swap" ? `${r.to} takes ${hours}` : hours ? `Has a shift then, ${hours}. I’ll help you find cover` : "No shift that day"}</Muted>
              </div>
            </div>
            <div className="flex gap-2 [&>*]:flex-1">
              <Button kind="glass" disabled={busy || !canSend} aria-label={`Decline: ${what}, ${r.from}, ${dayText(r.date)}`} onClick={() => answer(false)}>Decline</Button>
              <Button kind="orange" disabled={busy || !canSend} aria-label={`Approve: ${what}, ${r.from}, ${dayText(r.date)}`} onClick={() => answer(true)}>Approve</Button>
            </div>
          </section>
        );
      })}
      {!asks.length && <Nothing title="Nobody is waiting" detail="Swaps and days off come here when staff ask." />}
    </Screen>
  );
}

export function InviteScreen({ s, week, onOutlet, onBack }: { s: Shifts; week: string; onOutlet: (o: string) => void; onBack: () => void }) {
  const { busy, run, note } = useTap(s.act);
  const [sure, setSure] = useState(false);
  const w: PhoneWeek | undefined = s.view!.weeks.find((x) => x.start === week);
  if (!w) return <Gone title="Invite staff" onBack={onBack} />;
  const names = w.toInvite;
  const people = `${names.length} ${names.length === 1 ? "person" : "people"}`;
  const empty = w.outlets.reduce((n, o) => n + o.open + o.out, 0);
  return (
    <Screen title={names.length ? "Ready to invite staff?" : "Staff are invited"} detail={`${w.label}. ${names.length ? "Look through it first." : "I’ll tell you if someone can’t work."}`} onBack={onBack} actions={<>{note}{!!names.length && <Button kind="orange" disabled={busy || !s.view!.canSend} onClick={() => setSure(true)}>{busy ? "Sending" : `Invite ${people}`}</Button>}</>}>
      {!s.view!.canSend && <Notice title="KoreFi can’t message staff yet" detail="Connect Telegram in the full workspace." />}
      <Block title="Outlets">{w.outlets.map((o) => <Row key={o.name} title={o.name} detail={o.open + o.out ? `${o.open + o.out} with nobody` : "All filled"} value={`${o.shifts - o.open - o.out} of ${o.shifts}`} muted={!(o.open + o.out)} onClick={() => onOutlet(o.name)} />)}</Block>
      {!!names.length && <Block title="Who gets a message">{names.map((n) => <Row key={n} title={n} />)}</Block>}
      {sure && <Sheet title={`Send ${people} their shifts?`} detail={`${namesText(names.map(firstName))} get a message now and can say yes or no.${empty ? ` ${empty} ${empty === 1 ? "shift still has" : "shifts still have"} nobody.` : ""}`} onClose={() => setSure(false)}>
        <Button kind="orange" onClick={() => (setSure(false), void run({ do: "invite", week }))}>Yes, send them</Button>
        <Button kind="glass" onClick={() => setSure(false)}>Not now</Button>
      </Sheet>}
    </Screen>
  );
}

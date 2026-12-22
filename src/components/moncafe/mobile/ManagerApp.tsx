"use client";
// KoreFi on the phone, for a manager: Today (what needs them), Shifts, Stock and You. The stock is what staff shared.
// Everything else is a practice day kept on this phone (lib/moncafe/managerPractice): nobody is messaged, nothing is ordered.
// Someone signed in only sees made-up shifts once they open Practice. Plan: docs/manager-phone-app.md. Design: Figma 865:18815.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Check, ChevronLeft, ChevronRight, LogOut, Minus, Monitor, Package, Plus, Smartphone, Sparkles } from "lucide-react";
import { after, casesText, dayOfMonth, daysNextWeek, firstName, FREE, homeOutlet, isSample, managerAct, MANAGER_MOMENTS, managerMoment, managerTick, lowRows, NEARBY, newManager, nextWeek, orderLines, outletCount, outletRows, outletsNextWeek, outletsToday, PRACTICE_TEAM, practising, requestText, stocksFor, todos, type Alert, type ManagerAction, type ManagerMoment, type ManagerState, type OrderLine, type Place, type Todo } from "@/lib/moncafe/managerPractice";
import { FULL_COOKIE, namesText, worksAt, type Me, type TeamView } from "@/lib/moncafe/people";
import { newDay, shortDay, weekday } from "@/lib/moncafe/staffPractice";
import { isLowLine, type OutletStock } from "@/lib/moncafe/stock";
import { InstallGuide } from "./InstallGuide";
import { Button, Card, css, Notice, RoundButton, Row, Sheet } from "./phoneParts";
import { alertsText, testManagerAlert, turnOnManagerAlerts } from "./staffAlerts";
import { Art, clock, DateTile, Picture, staff, TabIcon } from "./staffParts";
import { Page } from "./StaffTabs";
import { amount, LOW, StockAt, useStock, when } from "./stockParts";

export const MANAGER_KEY = "kf-manager-practice";
type Tab = "today" | "shifts" | "stock" | "you";
/** A screen on top of the tabs. */
type View = { at: Exclude<Place, "stock"> } | { at: "outlet"; outlet: string } | { at: "order"; outlet: string } | { at: "team" };
type Act = (a: ManagerAction) => void;

const today = () => newDay("", "", new Date()).date;
function fresh(me: Me | null): ManagerState {
  const s = newManager(me?.name || "Marcus Reed", me?.outlets ?? [], today());
  return me ? s : managerMoment(s, "week", new Date()).state;
}
function kept(email: string): ManagerState | null {
  try {
    const k = JSON.parse(localStorage.getItem(MANAGER_KEY) ?? "null") as { email: string; state: ManagerState } | null;
    return k?.email === email && k.state.date === today() ? k.state : null;
  } catch {
    return null;
  }
}
const openFull = () => {
  document.cookie = `${FULL_COOKIE}=1; path=/; samesite=lax`;
  window.location.assign("/");
};
const Muted = ({ children }: { children: ReactNode }) => <p className="text-[15px] leading-5 text-[#6f6f6f]">{children}</p>;
const Practice = () => <p className="text-center text-[13px] leading-[18px] text-[#6f6f6f]">Practice. Nobody is messaged.</p>;

/** `me`: a manager who is signed in, for whom this is the app. Without: Marcus, seen from the staff's practice day. */
export function ManagerApp({ counted, onBack, me, problem: trouble, onSignOut }: { /** Opened from an alert about this outlet. */ counted?: string; onBack: () => void; me: Me | null; problem: string; onSignOut: () => void }) {
  const email = me?.email ?? "";
  const [state, setState] = useState<ManagerState>(() => {
    const k = kept(email);
    // Their outlets can change while they're signed in.
    return k ? managerTick(me ? { ...k, name: me.name || k.name, outlets: me.outlets.length ? me.outlets : k.outlets } : k, Date.now()).state : fresh(me);
  });
  const now = useRef(state);
  const { all, problem } = useStock();
  const [tab, setTab] = useState<Tab>(me && !counted ? "today" : "stock");
  const [views, setViews] = useState<View[]>([]);
  const [outlet, setOutlet] = useState(counted ?? "");
  const [alerts, setAlerts] = useState(alertsText);
  const [asking, setAsking] = useState(false);
  const [practice, setPractice] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const view = views.at(-1);
  /** null: loading. "": couldn't. */
  const [team, setTeam] = useState<TeamView | null | "">(me ? null : PRACTICE_TEAM);

  const set = useCallback((s: ManagerState) => {
    now.current = s;
    setState(s);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(MANAGER_KEY, JSON.stringify({ email, state }));
    } catch {} // Private browsing, or full: it lasts until the page closes.
  }, [email, state]);
  useEffect(() => {
    if (!me) return;
    let on = true;
    fetch("/api/moncafe/team", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      .then(async (r): Promise<TeamView | ""> => (r.ok ? await r.json() : ""))
      .catch((): "" => "")
      .then((t) => {
        if (!on) return;
        setTeam(t);
        // "Every outlet" by name, now that they're known.
        if (t && t.outlets.length) set({ ...now.current, outlets: t.outlets });
      });
    return () => {
      on = false;
    };
  }, [me, set]);
  const showing = view?.at;
  const nextAt = state.later.length ? Math.min(...state.later.map((l) => l.at)) : 0;
  useEffect(() => {
    if (!nextAt) return;
    const t = setTimeout(() => {
      const r = managerTick(now.current, Date.now());
      set(r.state);
      // Already looking at it: the screen changes by itself.
      const a = r.alerts.filter((x) => x.to !== showing).at(-1);
      if (a) setBanner(a);
    }, Math.max(0, nextAt - Date.now()));
    return () => clearTimeout(t);
  }, [nextAt, state, set, showing]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 6_000);
    return () => clearTimeout(t);
  }, [banner]);

  const act: Act = (a) => set(managerAct(now.current, a, new Date()));
  const stocks = stocksFor(state, all ?? []);
  const todo = todos(state, stocks);
  const push = (v: View) => setViews((l) => [...l, v]);
  const back = () => setViews((l) => l.slice(0, -1));
  const show = (to: Place, at?: string) => {
    setBanner(null);
    setPractice(false);
    if (to !== "stock") return setViews([{ at: to }]);
    const o = stocks.find((x) => x.outlet === at) ?? stocks[0];
    setTab("stock");
    if (!o) return setViews([]);
    setOutlet(o.outlet);
    setViews(o.items.some(isLowLine) ? [{ at: "order", outlet: o.outlet }] : []);
  };
  const happens = (id: ManagerMoment) => {
    // It's the first thing on Today, so no banner as well.
    set(managerMoment(now.current, id, new Date()).state);
    setPractice(false);
    setViews([]);
    setTab("today");
    setBanner(null);
  };
  const s = stocks.find((x) => x.outlet === outlet) ?? stocks[0];
  const ordering = view?.at === "order" ? stocks.find((x) => x.outlet === view.outlet) : undefined;

  return (
    <div className={staff.screen}>
      {view?.at === "week" && state.week ? (
        <Week s={state} act={act} onBack={back} onOutlet={(o) => push({ at: "outlet", outlet: o })} />
      ) : view?.at === "outlet" && state.week ? (
        <OutletWeek s={state} outlet={view.outlet} act={act} onBack={back} />
      ) : view?.at === "replies" && state.week ? (
        <Replies s={state} act={act} onBack={back} />
      ) : view?.at === "late" && state.late ? (
        <LateScreen s={state} act={act} onBack={back} />
      ) : view?.at === "requests" ? (
        <Requests s={state} act={act} onBack={back} />
      ) : view?.at === "delivery" && state.delivery ? (
        <DeliveryScreen s={state} act={act} onBack={back} />
      ) : view?.at === "team" && team ? (
        <TeamScreen team={team} onBack={back} />
      ) : ordering ? (
        <OrderScreen key={ordering.id} s={state} stock={ordering} act={act} onBack={back} />
      ) : (
        <>
          {tab === "today" && <Today s={state} me={me} todo={todo} stocks={stocks} loading={!all && !problem} problem={problem} onAlerts={me && alerts !== "On" ? () => setAsking(true) : undefined} onShow={show} onStock={(o) => (setOutlet(o), setTab("stock"))} onPractice={() => setPractice(true)} />}
          {tab === "shifts" && <Shifts s={state} hidden={!!me && !practising(state)} onShow={show} onOutlet={(o) => push({ at: "outlet", outlet: o })} onPractice={() => setPractice(true)} />}
          {tab === "stock" && (
            <Page title="Stock" detail={s?.outlet}>
              <div className="flex flex-col gap-3 px-4">
                {problem && <Notice title={problem} />}
                {stocks.length > 1 && (
                  <div className={`${staff.switch} overflow-x-auto`}>
                    {stocks.map((o) => <button key={o.outlet} type="button" aria-pressed={o === s} onClick={() => setOutlet(o.outlet)} className="px-3 whitespace-nowrap">{o.outlet}</button>)}
                  </div>
                )}
                {s ? <StockAt s={s} order={<AfterCount s={state} stock={s} onOpen={() => push({ at: "order", outlet: s.outlet })} />} /> : all && <Nothing title="No count yet" detail="The stock shows here as soon as staff share a count." art="inventory-full" />}
              </div>
            </Page>
          )}
          {tab === "you" && (
            <Page title="You">
              <div className="flex flex-col gap-3 px-4">
                <Card title={state.name} aside="Manager">
                  <Row title="Your team" detail={team ? `${team.staff.length} staff at ${team.outlets.length === 1 ? team.outlets[0] : `${team.outlets.length} outlets`}` : team === null ? "Loading" : "Couldn’t load it. Open KoreFi again."} onClick={team ? () => push({ at: "team" }) : undefined} />
                </Card>
                <InstallGuide />
                <div className={css.rows}>
                  <Row icon={Sparkles} title="Practice" detail="Try a late shift, a request or an order" onClick={() => setPractice(true)} />
                  {me && <Row icon={Bell} title="Alerts" detail="When staff share a stock count" value={alerts === "On" ? "On" : "Off"} muted onClick={() => setAsking(true)} />}
                  {me && <Row icon={Monitor} title="Full workspace" detail="Agents, dashboards and settings. Best on a computer" onClick={openFull} />}
                  <Row icon={Smartphone} title={me ? "Try the staff app" : "Back to the staff app"} detail="A practice day, as Nora" onClick={onBack} />
                  {me && <Row icon={LogOut} title="Sign out" detail={me.email} onClick={onSignOut} />}
                </div>
                {trouble && <Notice title={trouble} />}
              </div>
            </Page>
          )}
          <Tabs tab={tab} count={todo.length} onTab={setTab} />
        </>
      )}
      {banner && (
        <button type="button" className={staff.banner} onClick={() => show(banner.to)}>
          <Art name={banner.to === "stock" || banner.to === "delivery" ? "inventory-small" : "shifts-small"} size={38} />
          <span className="flex min-w-0 flex-1 flex-col" role="status">
            <span className="text-[15px] font-medium">{banner.title}</span>
            <span className="text-[14px] text-[#6f6f6f]">{banner.body}</span>
          </span>
        </button>
      )}
      {asking && <AlertsSheet alerts={alerts} onChange={() => setAlerts(alertsText())} onClose={() => setAsking(false)} />}
      {practice && (
        <Sheet title="Practice" detail="Pick what happens next. It’s made up: nobody is messaged and nothing is ordered." onClose={() => setPractice(false)}>
          <div className={css.rows}>
            {MANAGER_MOMENTS.filter((m) => m.id !== "count" || !all?.length).map((m) => <Row key={m.id} title={m.title} detail={m.detail} onClick={() => happens(m.id)} />)}
          </div>
          <Button kind="glass" onClick={() => (set(fresh(me)), setPractice(false), setViews([]), setTab("today"))}>Clear the practice day</Button>
        </Sheet>
      )}
    </div>
  );
}

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "today", label: "Today", icon: <TabIcon name="home" /> },
  { id: "shifts", label: "Shifts", icon: <TabIcon name="shifts" /> },
  { id: "stock", label: "Stock", icon: <Package size={22} strokeWidth={1.75} aria-hidden /> },
  { id: "you", label: "You", icon: <TabIcon name="user" /> },
];
const Tabs = ({ tab, count, onTab }: { tab: Tab; count: number; onTab: (t: Tab) => void }) => (
  <nav className={staff.tabs} aria-label="Sections">
    <div className={staff.pill}>
      <span aria-hidden className={staff.glide} style={{ transform: `translateX(${TABS.findIndex((t) => t.id === tab) * 100}%)` }} />
      {TABS.map((t) => (
        <button key={t.id} type="button" className={staff.tab} aria-current={tab === t.id ? "page" : undefined} aria-label={t.id === "today" && count ? `Today, ${count} waiting` : undefined} onClick={() => onTab(t.id)}>
          {t.icon}
          {t.label}
          {t.id === "today" && !!count && <span className={staff.badge} aria-hidden>{count}</span>}
        </button>
      ))}
    </div>
  </nav>
);

/** A screen on top of the tabs: back, a title, and what to do pinned at the bottom. */
const Screen = ({ title, detail, onBack, actions, children }: { title: string; detail?: string; onBack: () => void; actions?: ReactNode; children: ReactNode }) => (
  <>
    <div className={`${staff.scroll} ${staff.page}`} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: actions ? 190 : 32 }}>
      <div className="px-4 pt-3"><RoundButton aria-label="Back" onClick={onBack}><ChevronLeft size={22} /></RoundButton></div>
      <header className="flex flex-col gap-1 px-4 pt-3 pb-4">
        <h1 className="text-[26px] leading-8 font-medium">{title}</h1>
        {detail && <Muted>{detail}</Muted>}
      </header>
      <div className="flex flex-col gap-3 px-4">{children}</div>
    </div>
    {actions && <div className={`${staff.over} flex flex-col gap-2`} style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>{actions}</div>}
  </>
);
const Nothing = ({ title, detail, art }: { title: string; detail: string; art: "inventory-full" | "shifts-full" }) => (
  <section className={`${staff.now} flex items-center gap-3`}>
    <div className="flex flex-1 flex-col gap-1">
      <h2 className="text-[22px] leading-[29px] font-medium">{title}</h2>
      <Muted>{detail}</Muted>
    </div>
    <Art name={art} size={88} />
  </section>
);
/** What was decided, where the buttons were. */
const Done = ({ children }: { children: ReactNode }) => <p role="status" className="flex min-h-12 items-center justify-center gap-2 text-center text-[16px] font-medium"><Check size={20} className="shrink-0 text-[#d9610f]" aria-hidden />{children}</p>;

function AlertsSheet({ alerts, onChange, onClose }: { alerts: string; onChange: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const run = async (what: () => Promise<string>) => {
    setBusy(true);
    setSaid(await what());
    setBusy(false);
    onChange();
  };
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const [title, detail] =
    alerts === "On"
      ? ["Alerts are on", "You’ll hear when staff at your outlets share a stock count, also while KoreFi is closed."]
      : alerts === "Off"
        ? ["Turn on alerts", "KoreFi tells you when staff at your outlets share a stock count, also while it’s closed."]
        : alerts.startsWith("Off")
          ? ["Alerts are blocked", iphone ? "Open Settings, then Notifications, then KoreFi, and allow them." : "Allow notifications for this site in your browser’s settings."]
          : ["Add KoreFi to your home screen", iphone ? "iPhones only allow alerts from there. In Safari, tap Share, then Add to Home Screen. Open KoreFi from there, sign in, and turn on alerts." : "This browser can’t show alerts. Open KoreFi in Chrome."];
  return (
    <Sheet title={title} detail={detail} onClose={onClose}>
      {said && <p role="status" className="text-[15px] leading-5">{said}</p>}
      {alerts === "Off" && <Button kind="orange" disabled={busy} onClick={() => void run(turnOnManagerAlerts)}>{busy ? "Turning on" : "Turn on alerts"}</Button>}
      {alerts === "On" && <Button kind="orange" disabled={busy} onClick={() => void run(testManagerAlert)}>{busy ? "Sending" : "Send me a test"}</Button>}
      <Button kind="glass" onClick={onClose}>{alerts === "Off" ? "Not now" : "Done"}</Button>
    </Sheet>
  );
}

// ───────── Today ─────────

const LOW_SHOWN = 4;
const DONE_SHOWN = 3;
function Today({ s, me, todo, stocks, loading, problem, onAlerts, onShow, onStock, onPractice }: { s: ManagerState; me: Me | null; todo: Todo[]; stocks: OutletStock[]; loading: boolean; problem: string; /** They’re off. */ onAlerts?: () => void; onShow: (to: Place, outlet?: string) => void; onStock: (outlet: string) => void; onPractice: () => void }) {
  const [first, ...rest] = todo;
  const [more, setMore] = useState(false);
  const counted = (t: Todo) => stocks.find((o) => t.to === "stock" && o.outlet === t.outlet);
  const detail = (t: Todo) => (counted(t) ? `Shared ${when(counted(t)!.at)}` : t.detail);
  const outlets = outletRows(s, stocks, new Date());
  const low = lowRows(s, stocks);
  const people = !me || practising(s) ? outletsToday(s) : [];
  const several = outlets.length > 1;
  return (
    <Page title={`Hi ${firstName(s.name)}`} detail={`${weekday(s.date)}, ${outletCount(s)}`} aside={<button type="button" className={staff.practice} onClick={onPractice}>Practice</button>}>
      <div className="flex flex-col gap-3 px-4">
        {problem && <Notice title={problem} />}
        {first ? (
          <section className={`${staff.now} flex flex-col gap-3`} aria-live="polite">
            <div className="flex items-center gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-[13px] font-medium text-[#b84a06]">Now</p>
                <h2 className="text-[22px] leading-[29px] font-medium">{first.title}</h2>
                <Muted>{detail(first)}</Muted>
              </div>
              <Art name={first.to === "stock" || first.to === "delivery" ? "inventory-full" : "shifts-full"} size={72} />
            </div>
            {!!first.facts.length && (
              <dl className="flex gap-8">
                {first.facts.map(([k, v]) => <div key={k}><dt className="text-[13px] leading-[18px] text-[#6f6f6f]">{k}</dt><dd className="text-[17px] leading-6 font-medium">{v}</dd></div>)}
              </dl>
            )}
            <Button kind="orange" onClick={() => onShow(first.to, first.outlet)}>{first.go}</Button>
          </section>
        ) : (
          !loading && <Nothing title="Nothing needs you" detail="I’ll bring it here when something does." art="shifts-full" />
        )}
        {!!rest.length && <Card title="Also waiting">{rest.map((t) => <Row key={t.to + (t.outlet ?? "")} title={t.title} detail={detail(t)} onClick={() => onShow(t.to, t.outlet)} />)}</Card>}
        {!loading && (
          <Card title={several ? "Your outlets" : outlets[0].name} aside={several ? `${outlets.filter((o) => o.today).length} of ${outlets.length} counted today` : "Today"}>
            {outlets.map((o) => {
              const team = people.find((p) => p.name === o.name);
              return (
                <button key={o.name} type="button" disabled={!o.stock} onClick={() => onStock(o.name)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[15px] leading-[1.4] font-medium">{several ? o.name : "Stock count"}</span>
                    <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{!o.stock ? "No count yet" : o.today ? `Counted ${when(o.stock.at).replace("today ", "")} by ${firstName(o.stock.by)}` : `Last counted ${when(o.stock.at).split(" at ")[0]}`}</span>
                    {team && <span className={`text-[13px] leading-[1.4] ${team.late ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{team.late ? team.detail : `Staff: ${team.value} in`}</span>}
                  </span>
                  {o.stock && <span className={o.low ? LOW : "text-[15px] text-[#6f6f6f]"}>{o.low ? `${o.low} low` : "Nothing low"}</span>}
                  {o.stock && <ChevronRight size={18} className="shrink-0 text-[#6f6f6f]" aria-hidden />}
                </button>
              );
            })}
          </Card>
        )}
        {!!low.length && (
          <Card title="Running low" aside={`${low.length} ${low.length === 1 ? "item" : "items"}`}>
            {low.slice(0, more ? undefined : LOW_SHOWN).map(({ outlet, line, ordered }) => (
              <button key={outlet + line.key} type="button" onClick={() => onStock(outlet)} className="flex min-h-[60px] w-full items-center gap-3 py-2 text-left">
                <Picture name={line.name} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[15px] leading-[1.4] font-medium">{line.name}</span>
                  <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{several ? `${outlet}. ` : ""}Minimum {line.low}</span>
                </span>
                <span className="shrink-0 text-right text-[15px]">{ordered ? <span className="text-[#6f6f6f]">Practice order</span> : amount(line, line.count!)}</span>
              </button>
            ))}
            {low.length > LOW_SHOWN && !more && <button type="button" className="min-h-12 w-full text-[15px] font-medium text-[#b84a06]" onClick={() => setMore(true)}>Show {low.length - LOW_SHOWN} more</button>}
          </Card>
        )}
        {onAlerts && <Card><Row icon={Bell} title="Turn on alerts" detail="Know when staff share a stock count" onClick={onAlerts} /></Card>}
        {!!s.log.length && <Card title="Done today" aside={s.log.length > DONE_SHOWN ? `Last ${DONE_SHOWN} of ${s.log.length}` : undefined}>{s.log.slice(0, DONE_SHOWN).map((l, i) => <Row key={`${l.at}-${i}`} title={l.text} value={clock(l.at)} muted />)}</Card>}
      </div>
    </Page>
  );
}

// ───────── Shifts ─────────

function Shifts({ s, hidden, onShow, onOutlet, onPractice }: { s: ManagerState; hidden: boolean; onShow: (to: Place) => void; onOutlet: (o: string) => void; onPractice: () => void }) {
  const waiting = s.requests.filter((r) => !r.answer).length;
  const w = s.week;
  if (hidden)
    return (
      <Page title="Shifts">
        <div className="flex flex-col gap-3 px-4">
          <Nothing title="Not connected yet" detail="Your real schedule is in the full workspace. You can try how it works here first." art="shifts-full" />
          <Button kind="orange" onClick={onPractice}>Try it in Practice</Button>
          <Button kind="glass" onClick={openFull}>Open the full workspace</Button>
        </div>
      </Page>
    );
  return (
    <Page title="Shifts" detail={w ? `Next week, ${nextWeek(s)}` : "Next week isn’t planned yet"}>
      <div className="flex flex-col gap-3 px-4">
        {s.late && <Card title="Today"><Row title="Omar is late" detail={outletsToday(s)[0].detail} onClick={() => onShow("late")} /></Card>}
        {!!s.requests.length && <Card title="Requests"><Row title={waiting ? `${waiting} to answer` : "All answered"} detail="From Nora Kim" onClick={() => onShow("requests")} /></Card>}
        {w && (
          <>
            <Card title="Next week" aside={w.state === "ready" ? "Not sent" : "Sent to staff"}>
              {outletsNextWeek(s).map((o) => <Row key={o.name} title={o.name} detail={o.detail} value={o.value} muted={!o.open} onClick={() => onOutlet(o.name)} />)}
              {(w.state === "replies" || w.state === "done") && <Row title="Replies" detail={w.state === "done" ? "Everyone has a plan" : "Omar hasn’t answered"} onClick={() => onShow("replies")} />}
            </Card>
            {w.state === "ready" && <Button kind="orange" onClick={() => onShow("week")}>Check and invite staff</Button>}
          </>
        )}
        {!w && !s.late && !s.requests.length && <Nothing title="All quiet" detail="Next week shows here once KoreFi has planned it." art="shifts-full" />}
      </div>
    </Page>
  );
}

function Week({ s, act, onBack, onOutlet }: { s: ManagerState; act: Act; onBack: () => void; onOutlet: (o: string) => void }) {
  const w = s.week!;
  return (
    <Screen
      title={w.state === "ready" ? "Ready to invite staff?" : "Staff are invited"}
      detail={w.state === "ready" ? `${nextWeek(s)}. Nobody sees their shifts until you do.` : `${nextWeek(s)}. I’ll tell you if someone can’t work or doesn’t answer.`}
      onBack={onBack}
      actions={w.state === "ready" ? <><Button kind="orange" onClick={() => act({ do: "invite" })}>{w.fill === "filled" ? "Invite staff" : "Invite staff, fill the open shift after"}</Button><Practice /></> : <><Done>Invited</Done><Practice /></>}
    >
      <Card>{outletsNextWeek(s).map((o) => <Row key={o.name} title={o.name} detail={o.detail} value={o.value} muted={!o.open} onClick={() => onOutlet(o.name)} />)}</Card>
    </Screen>
  );
}

function OutletWeek({ s, outlet, act, onBack }: { s: ManagerState; outlet: string; act: Act; onBack: () => void }) {
  const [picking, setPicking] = useState(false);
  const days = daysNextWeek(s, outlet);
  const open = days.find((d) => d.open);
  const mine = outlet === homeOutlet(s);
  return (
    <Screen
      title={outlet}
      detail={`Next week, ${nextWeek(s)}`}
      onBack={onBack}
      actions={open ? s.week!.fill === "asking" ? <Done>Asking Finn</Done> : <Button kind="orange" onClick={() => setPicking(true)}>Fill the open shift</Button> : mine ? <Done>Finn has Friday’s shift</Done> : undefined}
    >
      <Card>
        {days.map((d) => (
          <div key={d.date} className="flex min-h-[60px] items-center gap-3 py-2.5">
            <DateTile date={d.date} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-medium">{d.shifts} shifts</span>
              <span className={`text-[13px] ${d.open ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{d.detail}</span>
            </span>
            {d.open && <span className="text-[15px] text-[#b84a06]">1 open</span>}
          </div>
        ))}
      </Card>
      {picking && (
        <Sheet title="Friday, 2–7 PM" detail={`Barista, ${outlet}`} onClose={() => setPicking(false)}>
          <div className={css.rows}>{FREE.map((p) => <Row key={p.name} title={p.name} detail={p.detail} />)}</div>
          <Muted>If Finn can’t, I ask the next person.</Muted>
          <Button kind="orange" onClick={() => (act({ do: "ask-fill" }), setPicking(false))}>Ask Finn first</Button>
          <Practice />
        </Sheet>
      )}
    </Screen>
  );
}

function Replies({ s, act, onBack }: { s: ManagerState; act: Act; onBack: () => void }) {
  const { omar } = s.week!;
  const line = { "": "I sent a message, then called", cover: "Finding cover for 4 shifts", covered: "Tessa and Finn each took 2 shifts", call: "You’re calling them" }[omar];
  return (
    <Screen
      title={omar === "covered" ? "Omar’s shifts are covered" : omar ? "Everyone else said yes" : "Omar hasn’t answered"}
      detail={`About next week, ${nextWeek(s)}`}
      onBack={onBack}
      actions={omar ? <><Done>{omar === "call" ? "You’re calling Omar" : omar === "cover" ? "Looking for cover" : "All covered"}</Done><Practice /></> : <><Button kind="orange" onClick={() => act({ do: "omar", how: "cover" })}>Find cover for Omar’s shifts</Button><Button kind="glass" onClick={() => act({ do: "omar", how: "call" })}>I’ll call Omar</Button><Practice /></>}
    >
      <Card title="Replies" aside="12 of 13 said yes">
        <Row title="Omar Haddad" detail={line} value={omar === "covered" ? "Covered" : "No answer"} />
        <Row title="Nora Kim" detail="Can’t work Saturday. Finn has it" value="Yes" muted />
        <Row title="Tessa Boyd" detail="All 4 shifts" value="Yes" muted />
        <Row title="10 more people" detail="All their shifts" value="Yes" muted />
      </Card>
    </Screen>
  );
}

function LateScreen({ s, act, onBack }: { s: ManagerState; act: Act; onBack: () => void }) {
  const home = homeOutlet(s);
  const { state } = s.late!;
  const asked = state !== "asking";
  const title = { asking: "Omar isn’t in yet", nobody: `Nobody at ${home} can cover`, away: "Asking Gia", covered: "Gia is covering", short: "Running one short", mine: "You’re sorting it out" }[state];
  const steps: [string, string, string][] = [
    ["6:35 AM", "Sent Omar a message", "No reply"],
    ["6:45 AM", "Called Omar", "No answer"],
    ["6:50 AM", `Asked 3 people at ${home}`, asked ? "None of them can" : "Waiting for them"],
    ...(state === "away" ? [["Now", "Asked Gia at 87th & Stoney", "If Gia can’t, I ask Hugo"] as [string, string, string]] : []),
    ...(state === "covered" ? [["Now", "Gia said yes", "On the way, $26 ride there and back"] as [string, string, string]] : []),
  ];
  return (
    <Screen
      title={title}
      detail={state === "nobody" ? `Without cover, ${home} has 3 people this morning instead of 4.` : `${home}, 6:30 AM–2 PM`}
      onBack={onBack}
      actions={
        <>
          {state === "nobody" ? (
            <>
              <Button kind="orange" onClick={() => act({ do: "late", how: "away" })}>Ask Gia, then Hugo</Button>
              <div className="flex gap-2 [&>*]:flex-1">
                <Button kind="glass" onClick={() => act({ do: "late", how: "short" })}>Run one short</Button>
                <Button kind="glass" onClick={() => act({ do: "late", how: "mine" })}>I’ll sort it</Button>
              </div>
            </>
          ) : state === "asking" ? (
            <Button kind="glass" onClick={() => act({ do: "late", how: "mine" })}>I’ll sort it myself</Button>
          ) : (
            <Done>{{ away: "Waiting for Gia", covered: "Covered", short: "I’ve stopped asking", mine: "I’ve stopped asking" }[state]}</Done>
          )}
          <Practice />
        </>
      }
    >
      {state === "nobody" && <Card title="From another outlet">{NEARBY.map((p) => <Row key={p.name} title={p.name} detail={p.detail} />)}</Card>}
      <Card title="So far">{steps.map(([at, what, then]) => <Row key={what} title={what} detail={then} value={at} muted />)}</Card>
    </Screen>
  );
}

function Requests({ s, act, onBack }: { s: ManagerState; act: Act; onBack: () => void }) {
  const left = s.requests.filter((r) => !r.answer).length;
  return (
    <Screen title="Requests" detail={left ? "I tell Nora as soon as you answer." : "All answered."} onBack={onBack}>
      {s.requests.map((r) => {
        const t = requestText(r);
        return (
          <section key={r.id} className={`${staff.now} flex flex-col gap-3`}>
            <div className="flex items-center gap-3">
              <DateTile date={r.date} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h2 className="text-[18px] leading-6 font-medium">{t.title}</h2>
                <p className="text-[15px] leading-5">Nora Kim, {t.line}</p>
                <Muted>{t.detail}</Muted>
              </div>
            </div>
            {r.answer ? (
              <Done>{r.answer === "yes" ? "Approved" : "Declined"}</Done>
            ) : (
              <div className="flex gap-2 [&>*]:flex-1">
                <Button kind="glass" aria-label={`Decline the ${t.title.toLowerCase()} on ${shortDay(r.date)} ${dayOfMonth(r.date)}`} onClick={() => act({ do: "answer", id: r.id, yes: false })}>Decline</Button>
                <Button kind="orange" aria-label={`Approve the ${t.title.toLowerCase()} on ${shortDay(r.date)} ${dayOfMonth(r.date)}`} onClick={() => act({ do: "answer", id: r.id, yes: true })}>Approve</Button>
              </div>
            )}
          </section>
        );
      })}
      <Practice />
    </Screen>
  );
}

/** Staff by outlet. Someone who works at two is under both. */
function TeamScreen({ team, onBack }: { team: TeamView; onBack: () => void }) {
  return (
    <Screen title="Your team" detail="Everyone who works at your outlets." onBack={onBack}>
      {team.outlets.map((o) => {
        const here = team.staff.filter((p) => worksAt(p, o));
        return (
          <Card key={o} title={o} aside={here.length ? `${here.length} staff` : undefined}>
            {here.map((p) => {
              const also = p.outlets.filter((x) => x !== o);
              return <Row key={p.name} title={p.name} detail={!p.outlets.length ? "Every outlet" : also.length ? `Also at ${namesText(also)}` : undefined} value={p.invited ? "Invited" : undefined} muted />;
            })}
            {!here.length && <p className="py-3 text-[15px] text-[#6f6f6f]">No staff here yet</p>}
          </Card>
        );
      })}
    </Screen>
  );
}

// ───────── Stock ─────────

function DeliveryScreen({ s, act, onBack }: { s: ManagerState; act: Act; onBack: () => void }) {
  const d = s.delivery!;
  const item = d.item.toLowerCase();
  return (
    <Screen
      title={`1 case of ${item} is missing`}
      detail={`Nora checked the ${homeOutlet(s)} delivery.`}
      onBack={onBack}
      actions={
        <>
          {d.state === "short" ? (
            <>
              <Button kind="orange" onClick={() => act({ do: "delivery", send: true })}>Send this email</Button>
              <Button kind="glass" onClick={() => act({ do: "delivery", send: false })}>I’ll sort it myself</Button>
            </>
          ) : (
            <Done>{d.state === "sent" ? "SJ Distributor is told" : "You’re sorting it out"}</Done>
          )}
          <p className="text-center text-[13px] leading-[18px] text-[#6f6f6f]">Practice. No email is sent.</p>
        </>
      }
    >
      <Card title="What came">
        <Row title={d.item} detail="Ordered 2 cases" value="1 case came" />
        <Row title="Everything else" detail="As ordered" done />
      </Card>
      {d.state !== "left" && (
        <Card title="Email to SJ Distributor">
          <p className="py-3 text-[16px] leading-[23px] whitespace-pre-line">{`Hi,\n\nToday’s delivery to ${homeOutlet(s)} came with 1 case of ${item}. We ordered 2.\n\nCan you bring the missing case, or take it off the bill?\n\n${s.name}`}</p>
        </Card>
      )}
    </Screen>
  );
}

/** Under the count: the order still to check, or what was approved. */
function AfterCount({ s, stock, onOpen }: { s: ManagerState; stock: OutletStock; onOpen: () => void }) {
  const o = s.orders[stock.id];
  if (o) return <div className="mt-1 border-t border-[#e9e5e2]"><Row title="Order approved" detail={`${clock(o.at)}. Practice, not sent`} onClick={onOpen} /></div>;
  return stock.items.some(isLowLine) ? <Button kind="orange" className="mt-2" onClick={onOpen}>Check the order</Button> : null;
}

function OrderScreen({ s, stock, act, onBack }: { s: ManagerState; stock: OutletStock; act: Act; onBack: () => void }) {
  const [all] = useState(() => orderLines(stock));
  const [cases, setCases] = useState<Record<string, number>>(() => Object.fromEntries(all.filter((l) => l.cases).map((l) => [l.line.key, l.cases])));
  const [sheet, setSheet] = useState<"add" | "send" | null>(null);
  const order = s.orders[stock.id];
  const picked = order?.cases ?? cases;
  const shown = all.filter((l) => l.line.key in picked);
  const chosen = shown.filter((l) => picked[l.line.key] > 0);
  const suppliers = [...new Set(chosen.map((l) => l.supplier))].join(" and ") || "SJ Distributor";
  const change = (l: OrderLine, by: number) => setCases((c) => ({ ...c, [l.line.key]: Math.min(99, Math.max(0, (c[l.line.key] ?? 0) + by)) }));
  const items = `${chosen.length} ${chosen.length === 1 ? "item" : "items"}`;
  return (
    <Screen
      title={order ? "Order approved" : `Order for ${stock.outlet}`}
      detail={order ? `${stock.outlet}, ${clock(order.at)}. This is practice, so nothing was sent to ${suppliers}.` : `From ${isSample(stock) ? "a sample count" : `${firstName(stock.by)}’s count`}, ${when(stock.at)}. Enough to get back to the minimum.`}
      onBack={onBack}
      actions={
        order ? undefined : (
          <>
            <Button kind="orange" disabled={!chosen.length} onClick={() => setSheet("send")}>Approve {items}</Button>
            <Button kind="glass" onClick={() => (act({ do: "seen", stock }), onBack())}>Not now</Button>
          </>
        )
      }
    >
      <Card>
        {shown.map((l) => {
          const n = picked[l.line.key];
          const has = `${l.line.count} now${n ? `, ${after(l, n)} after` : ""}${isLowLine(l.line) ? `. Minimum ${l.line.low}` : ""}`;
          return (
            <div key={l.line.key} className="flex min-h-[72px] items-center gap-3 py-2.5">
              <Picture name={l.line.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[16px] font-medium">{l.line.name}</span>
                <span className="text-[13px] leading-[18px] text-[#6f6f6f]">{has}</span>
              </span>
              {order ? (
                <span className="shrink-0 text-[16px]">{casesText(l, n)}</span>
              ) : (
                <span className="flex shrink-0 items-center gap-1">
                  <RoundButton aria-label={`Less ${l.line.name.toLowerCase()}`} disabled={!n} onClick={() => change(l, -1)}><Minus size={18} /></RoundButton>
                  <span className="min-w-[54px] text-center text-[15px] leading-[18px]" aria-live="polite">{casesText(l, n)}</span>
                  <RoundButton aria-label={`More ${l.line.name.toLowerCase()}`} onClick={() => change(l, 1)}><Plus size={18} /></RoundButton>
                </span>
              )}
            </div>
          );
        })}
      </Card>
      {!order && shown.length < all.length && <Button kind="glass" onClick={() => setSheet("add")}><Plus size={18} aria-hidden />Add an item</Button>}
      {!!stock.notes.length && <Card title="Notes from staff">{stock.notes.map((n) => <p key={n} className="py-3 text-[16px]">{n}</p>)}</Card>}
      {sheet === "add" && (
        <Sheet title="Add an item" onClose={() => setSheet(null)}>
          <div className={css.rows}>{all.filter((l) => !(l.line.key in cases)).map((l) => <Row key={l.line.key} title={l.line.name} detail={`${amount(l.line, l.line.count!)} now`} onClick={() => (change(l, 1), setSheet(null))} />)}</div>
        </Sheet>
      )}
      {sheet === "send" && (
        <Sheet title={`Approve the order for ${suppliers}?`} detail={`${stock.outlet}, ${items}`} onClose={() => setSheet(null)}>
          <div className={css.rows}>{chosen.map((l) => <Row key={l.line.key} title={l.line.name} value={casesText(l, picked[l.line.key])} />)}</div>
          <Muted>This is practice: nothing is sent to {suppliers} yet.</Muted>
          <Button kind="orange" onClick={() => (act({ do: "order", stock, cases }), setSheet(null))}>Yes, approve it</Button>
        </Sheet>
      )}
    </Screen>
  );
}

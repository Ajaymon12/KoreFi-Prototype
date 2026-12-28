"use client";
// KoreFi on the phone, for a manager: Today (what needs them), Shifts, Stock and Chats, with their account behind the
// round button. Built from the staff app's parts (StaffTabs, StaffChat), so both look the same. The stock is what staff
// shared, and a signed-in manager's shifts are the Schedule agent's (ManagerShifts). Everything in Practice is made up
// and kept on this phone (lib/moncafe/managerPractice): nobody is messaged, nothing is ordered. Plan: docs/manager-phone-app.md.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, ChevronRight, ClipboardList, Monitor, Package, Smartphone, UserRound, UsersRound } from "lucide-react";
import { chatFor, MANAGER_CHATS, newChats, pick, practiceShiftAnswer, put, readChat, stockAnswer, tell, unreadIn, type ManagerChatId, type ManagerChats, type ManagerMsg, type Told } from "@/lib/moncafe/managerChat";
import { dayOfMonth, daysNextWeek, firstName, FREE, homeOutlet, isSample, managerAct, MANAGER_MOMENTS, managerMoment, managerTick, lowRows, NEARBY, needsOrder, newManager, nextWeek, orderLines, outletCount, outletRows, outletsNextWeek, outletsToday, PRACTICE_TEAM, practising, requestText, stockKey, stocksFor, todos, withOrders, type ManagerAction, type ManagerMoment, type ManagerState, type Place } from "@/lib/moncafe/managerPractice";
import { shiftTodos, type Gap, type ManagerShiftAction, type ManagerShifts as ShiftsView } from "@/lib/moncafe/managerShifts";
import { FULL_COOKIE, worksAt, namesText, type Me, type TeamView } from "@/lib/moncafe/people";
import { newDay, shortDay } from "@/lib/moncafe/staffPractice";
import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { money, totalOf } from "@/lib/moncafe/orderMessage";
import { isLowLine, sentText, type OutletStock } from "@/lib/moncafe/stock";
import { NEXT, useDemoLock } from "@/lib/moncafe/demoLock";
import { ClearStock } from "./ClearStock";
import { keptChatModel, keptHearing } from "./countSheets";
import { InstallGuide } from "./InstallGuide";
import { AsksScreen, Done, GapScreen, InviteScreen, Muted, Nothing, OutletScreen, RealShifts, Screen, useShifts } from "./ManagerShifts";
import { go } from "./moves";
import { OrderScreen, type Approve } from "./OrderScreen";
import { Button, Card, css, Notice, RoundButton, Row, Sheet } from "./phoneParts";
import { alertsText, testManagerAlert, turnOnManagerAlerts } from "./staffAlerts";
import { ChatScreen, Composer } from "./StaffChat";
import { Chips, dayIndex, ItemPictures, LockedTile, StockBars, Tile, Tiles, ToDo, WeekBars } from "./Summary";
import { Art, clock, DateTile, staff, TabIcon } from "./staffParts";
import { Asking, BuildingNext, ChatRow, LockedChat, Heading, Page, TabBar } from "./StaffTabs";
import { useStock } from "../useStock";
import { LOW, StockAt, when } from "./stockParts";

export const MANAGER_KEY = "kf-manager-practice";
type Tab = "today" | "shifts" | "stock" | "chats";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "today", label: "Today", icon: <TabIcon name="home" /> },
  { id: "shifts", label: "Shifts", icon: <TabIcon name="shifts" /> },
  { id: "stock", label: "Stock", icon: <Package size={22} strokeWidth={1.75} aria-hidden /> },
  { id: "chats", label: "Chats", icon: <TabIcon name="chat" /> },
];
const practiceChats = (name: string, from: number): ManagerChats => ({ ...newChats(name, Date.now()), nextId: from + 3 });
/** A screen on top of the tabs. The `real-` ones are the real schedule. */
type View = { at: Exclude<Place, "stock"> } | { at: "outlet"; outlet: string } | { at: "order"; outlet: string } | { at: "team" } | { at: "you" } | { at: "chat"; id: ManagerChatId } | { at: "real-gap"; gap: Gap } | { at: "real-asks" } | { at: "real-invite"; week: string } | { at: "real-outlet"; week: string; outlet: string };
type Act = (a: ManagerAction) => void;
/** Something that needs them, from the practice day, the stock or the real schedule. `key` is new when it changes. */
type Item = { key: string; chat: ManagerChatId; title: string; detail: string; facts: [string, string][]; go: string; art: "inventory-full" | "shifts-full"; open: () => void; /** What to do, in Today’s words. */ next?: { title: string; detail: string } };
type Banner = { title: string; body: string; stock: boolean; open: () => void };

const today = () => newDay("", "", new Date()).date;
function fresh(me: Me | null, owner = ""): ManagerState {
  const s = newManager(me?.name || owner || "Marcus Reed", me?.outlets ?? [], today());
  return me ? s : managerMoment(s, "week", new Date()).state;
}
/** `before`: their real chats, put back when they stop practising. */
type Kept = { email: string; state: ManagerState; chats?: ManagerChats; before?: ManagerChats };
function kept(email: string): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(MANAGER_KEY) ?? "null") as Kept | null;
    return k?.email === email && k.state.date === today() ? k : null;
  } catch {
    return null;
  }
}
const openFull = () => {
  document.cookie = `${FULL_COOKIE}=1; path=/; samesite=lax`;
  window.location.assign("/");
};
const Practice = () => <p className="text-center text-[13px] leading-[18px] text-[#6f6f6f]">Practice. Nobody is messaged.</p>;

/** `me`: a manager who is signed in, for whom this is the app. Without: the manager's side seen from the staff's practice day, as `owner`, whoever is signed in, or Marcus. */
export function ManagerApp({ counted, onBack, me, owner = "", problem: trouble, onSignOut }: { /** Opened from an alert about this outlet. */ counted?: string; onBack: () => void; me: Me | null; owner?: string; problem: string; onSignOut: () => void }) {
  const email = me?.email ?? "";
  const [saved] = useState(() => kept(email));
  const [state, setState] = useState<ManagerState>(() => {
    const k = saved?.state;
    // Their outlets can change while they're signed in.
    return k ? managerTick(me ? { ...k, name: me.name || k.name, outlets: me.outlets.length ? me.outlets : k.outlets } : { ...k, name: owner || k.name }, Date.now()).state : fresh(me, owner);
  });
  const now = useRef(state);
  const [chats, setChats] = useState<ManagerChats>(() => (me || saved?.state.name === state.name ? saved?.chats : undefined) ?? newChats(state.name, Date.now()));
  const talk = useRef(chats);
  const [before, setBefore] = useState(saved?.before);
  const [tab, setTab] = useState<Tab>(me && !counted ? "today" : "stock");
  const [views, setViews] = useState<View[]>([]);
  const [outlet, setOutlet] = useState(counted ?? "");
  const [alerts, setAlerts] = useState(alertsText);
  const [sheet, setSheet] = useState<"alerts" | "practice" | "ask" | "leave" | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [busy, setBusy] = useState<ManagerChatId | null>(null);
  const [problem, setProblem] = useState("");
  const [sounds, setSounds] = useState<Record<number, string>>({});
  const view = views.at(-1);
  /** null: loading. "": couldn't. */
  const [team, setTeam] = useState<TeamView | null | "">(me ? null : PRACTICE_TEAM);
  /** The real schedule, unless they're trying the made-up one. */
  /** Only the stock is open, for a customer demo. */
  const locked = useDemoLock();
  const real = locked || (!!me && !practising(state));
  const shifts = useShifts(!!me);

  const seeStock = (o: string) => {
    setBanner(null);
    setSheet(null);
    setViews([]);
    setOutlet(o);
    setTab("stock");
  };
  const { all, problem: stockProblem, update, drop } = useStock((o) => {
    const low = o.items.filter(isLowLine).length;
    setBanner({ title: `${firstName(o.by)} counted ${o.outlet}`, body: `${o.counted} of ${o.items.length} items. ${low ? `${low} low` : needsOrder(o) ? "Nothing is low yet, but there’s an order to check" : "Nothing is low"}`, stock: true, open: () => seeStock(o.outlet) });
  });

  const set = useCallback((s: ManagerState) => {
    now.current = s;
    setState(s);
  }, []);
  const setTalk = useCallback((c: ManagerChats) => {
    talk.current = c;
    setChats(c);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(MANAGER_KEY, JSON.stringify({ email, state, chats, before } satisfies Kept));
    } catch {} // Private browsing, or full: it lasts until the page closes.
  }, [email, state, chats, before]);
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

  const act: Act = (a) => set(managerAct(now.current, a, new Date()));
  const stocks = stocksFor(state, all ?? []);
  const seen = withOrders(state, stocks);
  /** Approves an order. A real count's is saved for everyone; the sample's stays on this phone. */
  const approve: Approve = async (stock, cases, message, supplier) => {
    if (isSample(stock)) return act({ do: "order", stock, cases }), "";
    const res = await fetch("/api/moncafe/stock", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outlet: stock.outlet, id: stock.id, at: stock.at, cases, message, supplier }), signal: AbortSignal.timeout(45_000) }).catch(() => null);
    const r = (await res?.json().catch(() => null)) as { stock?: OutletStock; mine?: boolean; sheet?: "updated" | "failed" | "off"; error?: string } | null;
    if (!r?.stock) throw new Error(!res ? "Check your connection, then try again." : res.status < 500 && r?.error ? r.error : "The approval wasn’t saved. Try again in a minute.");
    update(r.stock);
    if (r.mine) act({ do: "order", stock, cases });
    return r.sheet === "updated" ? "The Google Sheet is updated." : r.sheet === "failed" ? "The Google Sheet may not have updated." : "";
  };
  const push = (v: View) => go("in", () => setViews((l) => [...l, v]));
  const back = () => go("out", () => (setViews((l) => l.slice(0, -1)), setProblem("")));
  const show = (to: Place, at?: string) => {
    setBanner(null);
    setSheet(null);
    if (to !== "stock") return setViews([{ at: to }]);
    const o = stocks.find((x) => x.outlet === at) ?? stocks[0];
    setTab("stock");
    if (!o) return setViews([]);
    setOutlet(o.outlet);
    setViews(needsOrder(o) ? [{ at: "order", outlet: o.outlet }] : []);
  };

  const showing = view?.at;
  const nextAt = state.later.length ? Math.min(...state.later.map((l) => l.at)) : 0;
  const alerted = useRef(show);
  useEffect(() => {
    alerted.current = show;
  });
  useEffect(() => {
    if (!nextAt) return;
    const t = setTimeout(() => {
      const r = managerTick(now.current, Date.now());
      set(r.state);
      // Already looking at it: the screen changes by itself.
      const a = r.alerts.filter((x) => x.to !== showing).at(-1);
      if (a) setBanner({ title: a.title, body: a.body, stock: a.to === "stock" || a.to === "delivery", open: () => alerted.current(a.to) });
    }, Math.max(0, nextAt - Date.now()));
    return () => clearTimeout(t);
  }, [nextAt, state, set, showing]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 8_000);
    return () => clearTimeout(t);
  }, [banner]);

  // ── What needs them ──
  const day: Item[] = todos(seen, stocks).filter((t) => !locked || t.to === "stock").map((t) => {
    const o = t.to === "stock" ? stocks.find((x) => x.outlet === t.outlet) : undefined;
    const stock = t.to === "stock" || t.to === "delivery";
    return { key: `${t.to}|${o ? stockKey(o) : t.title}`, chat: stock ? "stock" : "shifts", title: t.title, detail: o ? `Shared ${when(o.at)}` : t.detail, facts: t.facts, go: t.go, art: stock ? "inventory-full" : "shifts-full", open: () => show(t.to, t.outlet), next: o && { title: `Approve the order for ${o.outlet}`, detail: orderNames(o) } };
  });
  const theirs = real && !locked && shifts.view ? shiftTodos(shifts.view).map((t) => ({ urgent: t.urgent, item: { ...t, chat: "shifts", art: "shifts-full", open: () => {
    setSheet(null);
    setBanner(null);
    if (t.open.at === "shifts") return setViews([]), setTab("shifts");
    setViews([t.open.at === "gap" ? { at: "real-gap", gap: t.open.gap } : t.open.at === "asks" ? { at: "real-asks" } : { at: "real-invite", week: t.open.week }]);
  } } satisfies Item })) : [];
  const items: Item[] = [...theirs.filter((t) => t.urgent).map((t) => t.item), ...day, ...theirs.filter((t) => !t.urgent).map((t) => t.item)];
  // KoreFi says it in the chat too. A count with nothing to order needs no answer, so it's only said there.
  const told: Told[] = [
    ...stocks.filter((o) => !needsOrder(o) && new Date(o.at).toDateString() === new Date().toDateString()).map((o): Told => ({ key: `count|${stockKey(o)}`, chat: "stock", text: `${firstName(o.by)} counted ${o.outlet}: ${o.counted} of ${o.items.length} items, and there’s nothing to order.`, go: "See the stock", quiet: false })),
    // The most urgent last, so it’s the newest in the chat.
    ...items.toReversed().map((i): Told => ({ key: i.key, chat: i.chat, text: `${i.title}. ${i.detail}.`, go: i.go, quiet: true })),
  ];
  const news = JSON.stringify(told);
  useEffect(() => {
    const c = tell(talk.current, JSON.parse(news) as Told[], Date.now());
    if (c !== talk.current) setTalk(c);
  }, [news, setTalk]);
  const reading = view?.at === "chat" ? view.id : null;
  useEffect(() => {
    if (reading) setTalk(readChat(talk.current, reading));
  }, [reading, chats, setTalk]);

  // ── The chats ──
  const say = (id: ManagerChatId, m: Omit<ManagerMsg, "id" | "at">) => setTalk(put(talk.current, id, m, Date.now()));
  const send = async <T,>(fields: Record<string, string | Blob>): Promise<T> => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch("/api/moncafe/manager/ask", { method: "POST", body: form, signal: AbortSignal.timeout(45_000) }).catch(() => null);
    const r = (await res?.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res) throw new Error("Check your connection, then try again.");
    if (!res.ok || !r) throw new Error(res.status < 500 && r?.error ? r.error : "KoreFi couldn’t answer just now. Try again in a minute.");
    return r;
  };
  const wait = async (id: ManagerChatId, work: () => Promise<void>) => {
    setBusy(id);
    setProblem("");
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(null);
  };
  const openChat = (id: ManagerChatId) => {
    setSheet(null);
    if (reading === id) return;
    go("in", () => (setProblem(""), setTab("chats"), setViews([{ at: "chat", id }])));
  };
  const answer = async (id: ManagerChatId, text: string) => {
    const known = id === "stock" ? stockAnswer(text, stocks, when) : real ? null : practiceShiftAnswer(text, now.current);
    if (known) return say(id, { who: "korefi", text: known });
    const history = talk.current.msgs[id].slice(-7, -1).flatMap((m) => (m.text ? [{ role: m.who === "you" ? "user" : "assistant", text: m.text }] : []));
    const r = await send<{ text: string; buttons?: { label: string; action: ManagerShiftAction }[] }>({ chat: id, text, history: JSON.stringify(history), chatModel: keptChatModel() });
    say(id, { who: "korefi", text: r.text, ...(r.buttons?.length && { choices: r.buttons.map((b, i) => ({ id: String(i), label: b.label })), does: Object.fromEntries(r.buttons.map((b, i) => [String(i), b.action])) }) });
  };
  const names = COUNT_ITEMS.map((i) => i.name);
  const write = (text: string, at?: ManagerChatId) => {
    const id = at ?? chatFor(text, names);
    openChat(id);
    say(id, { who: "you", text });
    void wait(id, () => answer(id, text));
  };
  const note = (blob: Blob, seconds: number, at?: ManagerChatId) => {
    const model = keptHearing();
    const id = at ?? "shifts";
    const hear = async () => (await send<{ heard: string }>({ audio: blob, model })).heard;
    openChat(id);
    say(id, { who: "you", voice: seconds });
    const n = talk.current.msgs[id].at(-1)!.id;
    setSounds((s) => ({ ...s, [n]: URL.createObjectURL(blob) }));
    void wait(id, async () => {
      const text = await hear();
      if (!text) return say(id, { who: "korefi", text: "I couldn’t hear that. Try again, or type it." });
      // Asked from anywhere: it belongs in the other chat after all.
      if (!at && chatFor(text, names) !== id) return write(text);
      await answer(id, text);
    });
  };
  const tapped = (id: ManagerChatId, m: ManagerMsg, choice: string) => {
    if (choice === "open") {
      const i = items.find((x) => x.key === m.about);
      if (i) return i.open();
      const o = stocks.find((x) => m.about === `count|${stockKey(x)}`);
      return o ? seeStock(o.outlet) : say(id, { who: "korefi", text: "That one is already sorted." });
    }
    const a = m.does?.[choice];
    if (!a || busy) return;
    setTalk(pick(talk.current, id, m.id, choice));
    say(id, { who: "you", text: m.choices!.find((c) => c.id === choice)!.label });
    void wait(id, async () => {
      try {
        say(id, { who: "korefi", text: await shifts.act(a) });
      } catch (e) {
        setTalk(pick(talk.current, id, m.id, undefined));
        throw e;
      }
    });
  };

  const happens = (id: ManagerMoment) => {
    // Practice has its own chats: a button from the real ones would message real staff.
    if (real) {
      setBefore(talk.current);
      setTalk(practiceChats(now.current.name, talk.current.nextId));
    }
    // It's the first thing on Today, so no banner as well.
    set(managerMoment(now.current, id, new Date()).state);
    setSheet(null);
    setViews([]);
    setTab("today");
    setBanner(null);
  };
  const clear = () => {
    drop(state.outlets);
    set(me ? { ...fresh(me), outlets: now.current.outlets } : fresh(me, owner));
    if (!me) setTalk(newChats(now.current.name, Date.now()));
    // Nothing made up stays in their real chats.
    else if (before) setTalk({ ...before, nextId: talk.current.nextId });
    setBefore(undefined);
    setSheet(null);
    setViews([]);
    setTab("today");
  };
  const s = stocks.find((x) => x.outlet === outlet) ?? stocks[0];
  const ordering = view?.at === "order" ? stocks.find((x) => x.outlet === view.outlet) : undefined;
  const profile = <RoundButton aria-label="You" onClick={() => push({ at: "you" })}><UserRound size={20} strokeWidth={1.75} /></RoundButton>;
  const trying = me && !real && <TryingOut onStop={clear} />;
  const toGap = (gap: Gap) => push({ at: "real-gap", gap });

  if (view?.at === "chat")
    return (
      <ChatScreen key={view.id} name={MANAGER_CHATS[view.id]} day={real ? "Today" : "Practice, today"} art={view.id === "shifts" ? "shifts-small" : "inventory-small"} msgs={chats.msgs[view.id]} thinking={busy === view.id} problem={problem} sounds={sounds} onBack={back} onTap={(m, c) => tapped(view.id, m, c)}>
        <Composer placeholder="Message" models photos={false} onSend={{ text: (t) => write(t, view.id), voice: (b, n) => note(b, n, view.id), photo: () => {} }} />
      </ChatScreen>
    );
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
      ) : view?.at === "real-gap" && shifts.view ? (
        <GapScreen s={shifts} gap={view.gap} onBack={back} />
      ) : view?.at === "real-asks" && shifts.view ? (
        <AsksScreen s={shifts} onBack={back} />
      ) : view?.at === "real-invite" && shifts.view ? (
        <InviteScreen s={shifts} week={view.week} onOutlet={(o) => push({ at: "real-outlet", week: view.week, outlet: o })} onBack={back} />
      ) : view?.at === "real-outlet" && shifts.view ? (
        <OutletScreen s={shifts} week={view.week} outlet={view.outlet} today={state.date} onGap={toGap} onBack={back} />
      ) : view?.at === "team" && team ? (
        <TeamScreen team={team} onBack={back} />
      ) : view?.at === "you" ? (
        <YouScreen name={state.name} me={me} team={team} alerts={alerts} trouble={trouble} onTeam={() => push({ at: "team" })} onAlerts={() => setSheet("alerts")} onPractice={() => setSheet("practice")} onStaff={onBack} onLeave={() => setSheet("leave")} onBack={back} />
      ) : ordering ? (
        <OrderScreen key={stockKey(ordering)} s={seen} stock={ordering} onSeen={() => act({ do: "seen", stock: ordering })} approve={approve} onBack={back} />
      ) : (
        <>
          {tab === "today" && <Today s={seen} real={real} items={items} stocks={stocks} shifts={shifts.view} loading={!all && !stockProblem} problem={stockProblem} aside={profile} trying={trying} onAlerts={me && alerts !== "On" ? () => setSheet("alerts") : undefined} onStock={(o) => (o ? seeStock(o) : setTab("stock"))} onOrder={(o) => push({ at: "order", outlet: o })} onShifts={() => setTab("shifts")} onRequests={() => push({ at: real ? "real-asks" : "requests" })} />}
          {tab === "shifts" && (locked ? <BuildingNext title="Shifts" aside={profile} /> : real ? <RealShifts s={shifts} aside={profile} onOutlet={(week, o) => push({ at: "real-outlet", week, outlet: o })} onGap={toGap} onAsks={() => push({ at: "real-asks" })} onInvite={(week) => push({ at: "real-invite", week })} onFull={openFull} onPractice={() => setSheet("practice")} /> : <Shifts s={state} aside={profile} trying={trying} onShow={show} onOutlet={(o) => push({ at: "outlet", outlet: o })} />)}
          {tab === "stock" && (
            <Page title="Stock" detail={s?.outlet} aside={profile}>
              <div className="flex flex-col gap-3 px-4">
                {stockProblem && <Notice title={stockProblem} />}
                {stocks.length > 1 && (
                  <div className={`${staff.switch} overflow-x-auto`}>
                    {stocks.map((o) => <button key={o.outlet} type="button" aria-pressed={o === s} onClick={() => setOutlet(o.outlet)} className="px-3 whitespace-nowrap">{o.outlet}</button>)}
                  </div>
                )}
                {s ? <StockAt s={s} order={<AfterCount s={seen} stock={s} onOpen={() => push({ at: "order", outlet: s.outlet })} />} /> : all && <Nothing title="No count yet" detail="The stock shows here as soon as staff share a count." art="inventory-full" />}
              </div>
            </Page>
          )}
          {tab === "chats" && (
            <Page title="Chats" detail={outletCount(state)} aside={profile}>
              <div className="px-4">
                {(Object.keys(MANAGER_CHATS) as ManagerChatId[]).filter((id) => !locked || id === "stock").sort((a, b) => (chats.msgs[b].at(-1)?.at ?? 0) - (chats.msgs[a].at(-1)?.at ?? 0)).map((id) => {
                  const m = chats.msgs[id].at(-1);
                  return <ChatRow key={id} name={MANAGER_CHATS[id]} art={id === "shifts" ? "shifts-small" : "inventory-small"} said={m?.text?.split("\n")[0] ?? "Voice note"} at={m?.at} unread={unreadIn(chats, id)} onOpen={() => openChat(id)} />;
                })}
                {locked && <LockedChat name={MANAGER_CHATS.shifts} art="shifts-small" />}
              </div>
            </Page>
          )}
          <TabBar tabs={TABS} tab={tab} badges={{ today: items.length, chats: (locked ? 0 : unreadIn(chats, "shifts")) + unreadIn(chats, "stock") }} onTab={setTab} onAsk={() => (locked ? openChat("stock") : setSheet("ask"))} />
        </>
      )}
      {banner && (
        <button type="button" className={staff.banner} onClick={() => (setBanner(null), banner.open())}>
          <Art name={banner.stock ? "inventory-small" : "shifts-small"} size={38} />
          <span className="flex min-w-0 flex-1 flex-col" role="status">
            <span className="text-[15px] font-medium">{banner.title}</span>
            <span className="text-[14px] text-[#6f6f6f]">{banner.body}</span>
          </span>
        </button>
      )}
      {sheet === "ask" && <Asking detail="Shifts, cover, or what’s in stock" often={["What’s low?", "Who’s working today?", "What’s open next week?"]} onSend={{ text: (t) => write(t), voice: (b, n) => note(b, n) }} onClose={() => setSheet(null)} />}
      {sheet === "alerts" && <AlertsSheet alerts={alerts} onChange={() => setAlerts(alertsText())} onClose={() => setSheet(null)} />}
      {sheet === "leave" && (
        <Sheet title="Sign out of KoreFi?" detail="You won’t get alerts about stock counts until you sign in again." onClose={() => setSheet(null)}>
          <Button kind="dark" onClick={() => setSheet(null)}>Stay</Button>
          <Button kind="glass" onClick={onSignOut}>Sign out</Button>
        </Sheet>
      )}
      {sheet === "practice" && (
        <Sheet title="Practice" detail="Pick what happens next. It’s made up: nobody is messaged and nothing is ordered. Clearing also removes your outlets’ counts and orders, and empties the Google Sheet." onClose={() => setSheet(null)}>
          <div className={css.rows}>
            {MANAGER_MOMENTS.filter((m) => m.id !== "count" || !all?.length).map((m) => <Row key={m.id} title={m.title} detail={m.detail} onClick={() => happens(m.id)} />)}
          </div>
          <ClearStock outlets={state.outlets} onCleared={clear}>Clear the practice day</ClearStock>
        </Sheet>
      )}
    </div>
  );
}

/** A signed-in manager is looking at made-up shifts instead of their own. */
const TryingOut = ({ onStop }: { onStop: () => void }) => (
  <div className="flex items-center gap-3 rounded-2xl border border-[#ffdcc2] bg-[#fff8f2] py-2 pr-2 pl-4">
    <p className="flex-1 text-[15px] leading-5">These shifts are practice, not your real ones.</p>
    <button type="button" className={staff.practice} onClick={onStop}>Stop</button>
  </div>
);

function YouScreen({ name, me, team, alerts, trouble, onTeam, onAlerts, onPractice, onStaff, onLeave, onBack }: { name: string; me: Me | null; team: TeamView | null | ""; alerts: string; trouble: string; onTeam: () => void; onAlerts: () => void; onPractice: () => void; onStaff: () => void; onLeave: () => void; onBack: () => void }) {
  const locked = useDemoLock();
  return (
    <Screen title={name} detail={me ? `Manager, ${me.email}` : "Manager, practice"} onBack={onBack} actions={me && <Button kind="glass" onClick={onLeave}>Sign out</Button>}>
      <div className={staff.plain}>
        <Row icon={UsersRound} title="Your team" detail={locked ? NEXT : team ? `${team.staff.length} staff at ${team.outlets.length === 1 ? team.outlets[0] : `${team.outlets.length} outlets`}` : team === null ? "Loading" : "Couldn’t load it. Open KoreFi again."} onClick={team && !locked ? onTeam : undefined} />
        {me && <Row icon={Bell} title="Alerts" detail={alerts === "On" ? "On, when staff share a stock count" : alerts} onClick={onAlerts} />}
        {!locked && <Row icon={ClipboardList} title="Practice" detail="Try a late shift, a request or an order" onClick={onPractice} />}
        {me && !locked && <Row icon={Monitor} title="Full workspace" detail="Agents, dashboards and settings. Best on a computer" onClick={openFull} />}
        <Row icon={Smartphone} title={me ? "Try the staff app" : "Back to the staff app"} detail={locked ? "What staff see when they count" : "A practice day, as Nora"} onClick={onStaff} />
      </div>
      <InstallGuide />
      {trouble && <Notice title={trouble} />}
    </Screen>
  );
}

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

const DONE_SHOWN = 3;
const orderNames = (o: OutletStock) => {
  const names = orderLines(o).filter((l) => l.cases).map((l) => l.line.name.toLowerCase());
  return `For ${names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" and ")}`;
};

function Today({ s, real, items, stocks, shifts, loading, problem, aside, trying, onAlerts, onStock, onOrder, onShifts, onRequests }: { s: ManagerState; /** Their own shifts, not practice. */ real: boolean; items: Item[]; stocks: OutletStock[]; /** The real schedule. null: not here yet. */ shifts: ShiftsView | null; loading: boolean; problem: string; aside: ReactNode; trying: ReactNode; /** They’re off. */ onAlerts?: () => void; onStock: (outlet?: string) => void; onOrder: (outlet: string) => void; onShifts: () => void; onRequests: () => void }) {
  const locked = useDemoLock();
  const [first, ...rest] = items;
  const outlets = outletRows(s, stocks, new Date());
  const people = real ? [] : outletsToday(s);
  const several = outlets.length > 1;
  const lows = lowRows(s, stocks);

  // ── Orders: what's waiting, or else what was approved ──
  const waiting = stocks.filter((o) => !s.orders[o.id] && needsOrder(o));
  const approved = stocks.filter((o) => s.orders[o.id]);
  const orders = waiting.length ? waiting : approved;
  const lines = orders.flatMap((o) => orderLines(o).map((item) => ({ item, n: s.orders[o.id] ? (s.orders[o.id].cases[item.line.key] ?? 0) : item.cases })).filter((l) => l.n));

  // ── Shifts and requests ──
  const week = shifts?.weeks.find((w) => w.when === "next") ?? shifts?.weeks[0];
  const gaps = week ? shifts!.gaps.filter((g) => g.week === week.start) : [];
  const open = real ? (week?.outlets.reduce((n, o) => n + o.open + o.out, 0) ?? 0) : outletsNextWeek(s).filter((o) => o.open).length;
  const planned = real ? !!week : !!s.week;
  const asks = real ? (shifts?.asks ?? []).map((a) => ({ kind: a.kind, from: a.from })) : s.requests.filter((r) => !r.answer).map((r) => ({ kind: r.id, from: "Nora Kim" }));
  const from = [...new Set(asks.map((a) => firstName(a.from)))];
  const shown = stocks.find((o) => o.outlet === outlets.find((x) => x.stock)?.name);
  return (
    <Page title={`Hi ${firstName(s.name)}`} detail={new Date(`${s.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })} aside={aside}>
      <div className="flex flex-col gap-3 px-4">
        {trying}
        {problem && <Notice title={problem} />}
        {loading ? (
          <ToDo done={0} total={1} label="" title="Getting your day" detail="One moment" />
        ) : (
          <ToDo done={s.log.length} total={s.log.length + items.length} label={first ? "Next" : ""} title={first ? (first.next?.title ?? first.title) : "Nothing needs you"} detail={first ? (first.next?.detail ?? first.detail) : "I’ll tell you when something does."} onOpen={first?.open} />
        )}
        <Tiles>
          <Tile title="Orders" label={waiting.length ? "To approve" : approved.length ? "Approved" : "To approve"} value={loading ? "–" : orders.length ? money(totalOf(lines)) : "None"} onOpen={orders.length ? () => onOrder(orders[0].outlet) : undefined}><ItemPictures names={lines.map((l) => l.item.line.name)} /></Tile>
          <Tile title="Stock" label="Running low" value={loading ? "–" : !stocks.length ? "No count" : `${lows.length} ${lows.length === 1 ? "item" : "items"}`} onOpen={stocks.length ? () => onStock(shown?.outlet) : undefined}>{shown && <StockBars items={shown.items} />}</Tile>
          {locked ? (
            <><LockedTile title="Shifts" /><LockedTile title="Requests" /></>
          ) : (
            <>
              <Tile title="Shifts" label={real && week && week.when !== "next" ? "This week" : "Next week"} value={real && !shifts ? "–" : !planned ? "Not planned" : open ? `${open} open` : "All filled"} onOpen={onShifts}><WeekBars mark={!planned ? [] : real ? gaps.map((g) => dayIndex(g.shift.date)) : open ? [4] : []} /></Tile>
              <Tile title="Requests" label={from.length ? `From ${from.length > 2 ? `${from.length} people` : from.join(" and ")}` : "From staff"} value={real && !shifts ? "–" : asks.length ? `${asks.length} to answer` : "None"} onOpen={asks.length ? onRequests : undefined}><Chips names={[...new Set(asks.map((a) => (a.kind === "swap" ? "Swap" : "Day off")))]} /></Tile>
            </>
          )}
        </Tiles>
        {onAlerts && <div className={staff.list}><Row icon={Bell} title="Turn on alerts" detail="They’re off, so you won’t hear when staff share a count" onClick={onAlerts} /></div>}
        {!!rest.length && (
          <>
            <Heading>Also waiting</Heading>
            <div className={staff.plain}>{rest.map((t) => <Row key={t.key} title={t.title} detail={t.detail} onClick={t.open} />)}</div>
          </>
        )}
        {!loading && several && (
          <>
            <Heading aside={`${outlets.filter((o) => o.today).length} of ${outlets.length} counted today`}>Your outlets</Heading>
            <div className={staff.plain}>
              {outlets.map((o) => {
                const team = people.find((p) => p.name === o.name);
                return (
                  <button key={o.name} type="button" disabled={!o.stock} onClick={() => onStock(o.name)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[15px] leading-[1.4] font-medium">{o.name}</span>
                      <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{!o.stock ? "No count yet" : o.today ? `Counted ${when(o.stock.at).replace("today ", "")} by ${firstName(o.stock.by)}` : `Last counted ${when(o.stock.at).split(" at ")[0]}`}</span>
                      {team && <span className={`text-[13px] leading-[1.4] ${team.late ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{team.late ? team.detail : `Staff: ${team.value} in`}</span>}
                    </span>
                    {o.stock && <span className={o.low ? LOW : "text-[15px] text-[#6f6f6f]"}>{o.low ? `${o.low} low` : "Nothing low"}</span>}
                    {o.stock && <ChevronRight size={18} className="shrink-0 text-[#6f6f6f]" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {!!s.log.length && (
          <>
            <Heading aside={s.log.length > DONE_SHOWN ? `Last ${DONE_SHOWN} of ${s.log.length}` : undefined}>Done today</Heading>
            <div className={staff.plain}>{s.log.slice(0, DONE_SHOWN).map((l, i) => <Row key={`${l.at}-${i}`} title={l.text} value={clock(l.at)} muted />)}</div>
          </>
        )}
      </div>
    </Page>
  );
}

// ───────── Shifts ─────────

/** The practice day's shifts. The real ones: ManagerShifts. */
function Shifts({ s, aside, trying, onShow, onOutlet }: { s: ManagerState; aside: ReactNode; trying: ReactNode; onShow: (to: Place) => void; onOutlet: (o: string) => void }) {
  const waiting = s.requests.filter((r) => !r.answer).length;
  const w = s.week;
  return (
    <Page title="Shifts" detail={w ? `Next week, ${nextWeek(s)}` : "Next week isn’t planned yet"} aside={aside}>
      <div className="flex flex-col gap-3 px-4">
        {trying}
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
  const locked = useDemoLock();
  const o = s.orders[stock.id];
  if (o) return <div className="mt-1 border-t border-[#e9e5e2]"><Row title="Order approved" detail={isSample(stock) ? `${clock(o.at)}. Practice, not sent` : `${clock(o.at)}, by ${stock.order!.by}. ${sentText(stock.order!, locked)}`} onClick={onOpen} /></div>;
  return needsOrder(stock) ? <Button kind="orange" className="mt-2" onClick={onOpen}>Check the order</Button> : null;
}

"use client";
// KoreFi on the phone, for restaurant staff (/mobile): Today, Shifts, Chats and You, and the calls and messages behind
// them. It's a practice day for now: what KoreFi says comes from lib/moncafe/staffPractice, and the state stays on this
// phone. The stock count, the staff guide and reading a photo are the real ones. Design: Figma "Staff" 884:30144.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { countText, settled, type CountCallReply } from "@/lib/moncafe/countCall";
import { gramsText, type Packs } from "@/lib/moncafe/inventory";
import type { Me } from "@/lib/moncafe/people";
import { useDemoLock } from "@/lib/moncafe/demoLock";
import { act, chatName, dayOffText, first, hoursText, moment, newDay, openAsk, tick, unread, weekday, withUnit, type Action, type ChatId, type Effect, type MomentId, type StaffState } from "@/lib/moncafe/staffPractice";
import type { Line } from "./countVoice";
import { keepReport } from "./callReports";
import { Fix, keepVoice, keptChatModel, keptHearing, keptVoice, VoicePicker, keepLastCount, keptLang, lastCount } from "./countSheets";
import { NoSignal } from "./signal";
import { inLanguage, itemName, screenWord, unitWord } from "@/lib/moncafe/languages";
import { InstallGuide } from "./InstallGuide";
import { go } from "./moves";
import { Button, css, Sheet } from "./phoneParts";
import { alertsText, keepManagerAlerts, showAlert, stopManagerAlerts, turnOnAlerts } from "./staffAlerts";
import { AfterCall, AllowMic, micIsNew, NoMic } from "./CallEnd";
import { CallScreen, Ringing, useCall } from "./StaffCall";
import { StockCall, type Turn } from "./StockCall";
import { StaffChat } from "./StaffChat";
import { StaffFirstRun } from "./StaffFirstRun";
import { Opening } from "./Summary";
import { Art, staff } from "./staffParts";
import { ManagerApp, MANAGER_KEY } from "./ManagerApp";
import { liveSheet, postCount } from "./liveSheet";
import { AskSheet, BuildingNext, Chats, DayOffSheet, ManagerLooking, PracticeSheet, Shifts, STAFF_TABS, TabBar, Today, You, type TabId } from "./StaffTabs";

type Kept = { email: string; state: StaffState; count: CountCallReply | null };
const KEY = "kf-staff-practice";
const WHERE = "kf-staff-tab";
const signIn = () => window.location.assign(new URL("/access?next=/mobile", window.location.href));

function kept(email: string, person: string): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    // Another day, or someone else's phone: a new one.
    return k?.email === email && k.state.person === person && k.state.date === newDay("", "", new Date()).date ? k : null;
  } catch {
    return null;
  }
}

/** Who this is, first: the day is theirs. Whoever is signed in is called by their own name, also a manager looking at the staff app. Practice without a login is as Nora. */
export function StaffApp() {
  const [me, setMe] = useState<Me | null | undefined>();
  useEffect(() => {
    let on = true;
    fetch("/api/moncafe/me", { signal: AbortSignal.timeout(8_000) })
      .then(async (r) => (r.status === 401 ? (signIn(), undefined) : r.ok ? ((await r.json()) as Me) : null))
      .catch(() => null)
      .then((m) => on && m !== undefined && setMe(m));
    return () => {
      on = false;
    };
  }, []);
  return (
    <main className={`${css.app} fixed inset-0 flex justify-center`}>
      <div data-staff-app className="relative h-full w-full max-w-[430px] overflow-hidden">
        {me === undefined ? <Opening /> : (
          <StaffFirstRun manager={!!me?.gate && me.role === "manager"}>
            <Day me={me} />
          </StaffFirstRun>
        )}
      </div>
    </main>
  );
}

function Day({ me }: { me: Me | null }) {
  const email = me?.email ?? "";
  const mine = me?.role === "staff" ? me : null;
  const person = (me?.gate && me.name) || "Nora Kim";
  const outlet = mine?.outlets[0] ?? (!me?.outlets.length || me.outlets.includes("Hyde Park") ? "Hyde Park" : me.outlets[0]);
  const fresh = () => newDay(person, outlet, new Date());
  const [saved] = useState(() => kept(email, person));
  const [state, setState] = useState<StaffState>(() => tick(saved?.state ?? fresh(), Date.now()));
  const [count, setCount] = useState<CountCallReply | null>(saved?.count ?? null);
  // The newest of both, for what runs after a wait.
  const now = useRef(state);
  const sealed = useRef(saved?.count?.state ?? "");
  /** The Google Sheet while they count. */
  const [live] = useState(() => liveSheet());
  const sheeted = useRef<Promise<unknown>>(Promise.resolve());

  const [tab, setTab] = useState<TabId>(() => {
    try {
      return (sessionStorage.getItem(WHERE) as TabId | null) ?? "today";
    } catch {
      return "today";
    }
  });
  const [chat, setChat] = useState<{ id: ChatId; record: boolean } | null>(null);
  const [calling, setCalling] = useState<"stock" | "shifts" | "deliveries" | null>(null);
  /** The manager's side: what they get when a count is shared. Not for staff who are signed in. */
  const manager = !!me?.gate && me.role === "manager";
  const [managing, setManaging] = useState(manager);
  const mayManage = me?.role !== "staff";
  /** The outlet an alert was about. `n` is new with every tap. */
  const [counted, setCounted] = useState<{ outlet: string; n: number } | null>(() => {
    const outlet = manager && new URLSearchParams(window.location.search).get("stock");
    return outlet ? { outlet, n: 1 } : null;
  });
  // Their alerts are for whoever is signed in now.
  const signedIn = !!me?.gate;
  useEffect(() => {
    if (signedIn) void (manager ? alertsText() === "On" && keepManagerAlerts() : stopManagerAlerts());
  }, [signedIn, manager]);
  /** The stock count's own call: what was said, and the screens before and after it. */
  const [log, setLog] = useState<Turn[]>([]);
  const [allowing, setAllowing] = useState(false);
  const newMic = useRef(false);
  const [after, setAfter] = useState<{ why: "ended" | "lost"; seconds: number } | null>(null);
  useEffect(() => void micIsNew().then((n) => (newMic.current = n)), []);
  const [ringing, setRinging] = useState(false);
  const [noMic, setNoMic] = useState<"stock" | "shifts" | "deliveries" | null>(null);
  const [busy, setBusy] = useState<ChatId | null>(null);
  const [problem, setProblem] = useState("");
  const [sounds, setSounds] = useState<Record<number, string>>({});
  /** Only the count is open, for a customer demo. */
  const locked = useDemoLock();
  const [sheet, setSheet] = useState<"practice" | "day-off" | "voice" | "alerts" | "ask" | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ chat: ChatId; title: string; body: string } | null>(null);
  const [voice, setVoice] = useState(keptVoice);
  const [alerts, setAlerts] = useState(alertsText);
  const [line, setLine] = useState("");
  const call = useCall();

  const set = useCallback((s: StaffState) => {
    now.current = s;
    setState(s);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ email, state, count } satisfies Kept));
    } catch {} // Private browsing, or full: it lasts until the page closes.
  }, [email, state, count]);
  useEffect(() => {
    try {
      sessionStorage.setItem(WHERE, tab);
    } catch {}
  }, [tab]);
  // Messages that arrive in a moment.
  const nextAt = state.later.length ? Math.min(...state.later.map((l) => l.at)) : 0;
  useEffect(() => {
    if (!nextAt) return;
    const t = setTimeout(() => set(tick(now.current, Date.now())), Math.max(0, nextAt - Date.now()));
    return () => clearTimeout(t);
  }, [nextAt, state, set]);
  // What's on the screen has been read.
  const shown = chat?.id;
  const news = shown ? unread(state, shown) : 0;
  useEffect(() => {
    if (shown && news) set(act(now.current, { do: "read", chat: shown }, new Date()).state);
  }, [shown, news, set]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 6_000);
    return () => clearTimeout(t);
  }, [banner]);

  const showing = useRef<ChatId | null>(null);
  useEffect(() => {
    showing.current = shown ?? null;
  }, [shown]);
  const open = useCallback((id: ChatId, record = false, slide = true) => {
    setBanner(null);
    setSheet(null);
    setProblem("");
    // Sending a message opens the chat too: no slide when it's already there.
    if (slide && showing.current !== id) go("in", () => setChat({ id, record }));
    else setChat({ id, record });
  }, [setBanner, setSheet, setProblem, setChat]);
  // Tapping an alert: opened from it, or already open.
  useEffect(() => {
    const at = (v: unknown) => typeof v === "string" && v in now.current.chats && open(v as ChatId);
    const said = (e: MessageEvent<{ chat?: string; stock?: string }>) => {
      const outlet = e.data?.stock;
      if (!outlet) return void at(e.data?.chat);
      if (!manager) return;
      setManaging(true);
      setCounted((c) => ({ outlet, n: (c?.n ?? 0) + 1 }));
    };
    navigator.serviceWorker?.addEventListener("message", said);
    const url = new URL(window.location.href);
    const t = url.searchParams.has("chat") ? setTimeout(() => at(url.searchParams.get("chat"))) : undefined;
    if (t || url.searchParams.has("stock")) window.history.replaceState(null, "", url.pathname);
    return () => {
      clearTimeout(t);
      navigator.serviceWorker?.removeEventListener("message", said);
    };
  }, [open, manager]);

  // ── The server ──
  async function send<T>(url: string, fields: Record<string, string | Blob>): Promise<T> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (fields.audio) form.set("model", keptHearing());
    const res = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!res) throw new NoSignal("Check your connection, then try again.");
    const r = (await res.json().catch(() => null)) as (T & { error?: string; over?: boolean }) | null;
    if (res.status === 401) signIn();
    if (r?.over) sealed.current = "";
    if (!res.ok || !r) throw new Error(res.status >= 500 ? "KoreFi couldn’t answer just now. Try again in a minute." : (r?.error ?? "KoreFi couldn’t answer. Try again."));
    return r;
  }
  const ask = <T,>(fields: Record<string, string | Blob>) => send<T>("/api/moncafe/staff-ask", fields);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** One at a time, also between a call that's catching up and the chat: each carries the count the last one sent back. */
  const counting = (what: "start" | "say" | "ask" | "voice" | "fix" | "end", more: Record<string, string | Blob> = {}): Promise<CountCallReply> => {
    const run = async (what: string, more: Record<string, string | Blob>): Promise<CountCallReply> => {
      const { person, outlet } = now.current;
      if (what !== "start" && !sealed.current) await run("start", {});
      const r = await send<CountCallReply>("/api/moncafe/count-call", { do: what, state: sealed.current, person, outlet, chatModel: keptChatModel(), ...(what === "start" && { prev: lastCount(outlet), lang: keptLang() }), ...more });
      // Only an answer: the count hasn't changed.
      if (what === "ask") return r;
      sealed.current = r.state;
      setCount(r);
      live.note(r);
      if (r.end && r.done) keepLastCount(outlet, r.items);
      return r;
    };
    const p = queue.current.then(() => run(what, more));
    queue.current = p.catch(() => {});
    return p;
  };
  /** Shows KoreFi thinking in a chat while something is fetched, and says so there if it fails. */
  const wait = async (id: ChatId, work: () => Promise<void>) => {
    setBusy(id);
    setProblem("");
    try {
      await work();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setBusy(null);
  };

  // ── What staff do ──
  const apply = (a: Action): Effect | undefined => {
    const r = act(now.current, a, new Date());
    set(r.state);
    return r.effect;
  };
  const guide = async (id: ChatId, text: string) => {
    const { answer } = await ask<{ answer: string | null }>({ text, chatModel: keptChatModel() });
    apply({ do: "say", chat: id, text: answer ?? "I can help with your shifts, days off, running late, and how we do things here. What do you need?" });
  };
  /** The count is over: in the Google Sheet by itself. One at a time, and sharing waits for it, so the newest is always the one that stays. It's only tried once: sharing writes it again. */
  const toSheet = () => {
    const state = sealed.current;
    sheeted.current = Promise.all([live.stop(), sheeted.current]).then(() => postCount(state, "sheet")).then((r) => r === "failed" && setProblem("The Google Sheet may not have updated. Sharing the count tries again."), () => setProblem("The Google Sheet may not have updated. Sharing the count tries again."));
  };
  const sheetIdle = async () => void (await Promise.all([live.stop(), sheeted.current]));
  const follow = (e: Effect | undefined) => {
    if (!e) return;
    if (e.do === "guide") void wait(e.chat, () => guide(e.chat, e.text));
    if (e.do === "count") void wait("stock", async () => follow(apply({ do: "counted", reply: await counting("say", { text: e.text, chat: "1" }) })));
    if (e.do === "sheet") toSheet();
    if (e.do === "share") {
      void wait("stock", async () => {
        try {
          if (!count?.end) await counting("end");
          await sheetIdle();
          const { to, sheet } = await send<{ to?: string; sheet?: "updated" | "failed" | "off" }>("/api/moncafe/stock", { state: sealed.current });
          apply({ do: "shared", look: mayManage, to, sheet });
        } catch (e) {
          apply({ do: "not-shared" });
          throw e;
        }
      });
    }
    if (e.do === "see-stock") go("in", () => setManaging(true));
    if (e.do === "call-count") talk("stock");
  };
  const sayIn = (id: ChatId, text: string) => (open(id), follow(apply({ do: "text", chat: id, text })));
  const sendNote = (id: ChatId, blob: Blob, seconds: number) => {
    open(id);
    apply({ do: "note", chat: id, seconds });
    const note = now.current.chats[id].at(-1)!.id;
    setSounds((s) => ({ ...s, [note]: URL.createObjectURL(blob) }));
    if (id === "team") return;
    void wait(id, async () => {
      if (id === "stock") {
        const r = await counting("say", { audio: blob, chat: "1" });
        return follow(apply(r.heard ? { do: "counted", reply: r } : { do: "say", chat: id, text: "I couldn’t hear that. Try again, or type it." }));
      }
      const { heard } = await ask<{ heard: string }>({ audio: blob });
      if (!heard) return void apply({ do: "say", chat: id, text: "I couldn’t hear that. Try again, or type it." });
      const e = apply({ do: "text", chat: id, text: heard, quiet: true });
      if (e?.do === "guide") await guide(id, heard);
      else follow(e);
    });
  };
  const sendPhoto = (id: ChatId, file: Blob) => {
    const expected = now.current.tasks.some((t) => t.id === "delivery" && !t.done);
    const to = id === "team" || !expected ? id : "deliveries";
    open(to);
    void wait(to, async () => {
      const [small, big] = await shrink(file);
      apply({ do: "photo", chat: to, src: small });
      if (to !== "deliveries" || !expected) return;
      const seen = await ask<{ seen: { milk: number; oat: number } | null }>({ photo: big }).then((r) => r.seen, () => null);
      apply({ do: "photo-read", seen });
    });
  };
  const happens = (id: MomentId) => {
    setSheet(null);
    if (id === "call") {
      if (openAsk(now.current, "shifts")?.ask !== "week") set(moment(now.current, "week", new Date()).state);
      setChat(null);
      return setRinging(true);
    }
    if (id === "count") {
      void live.stop();
      sealed.current = "";
      setCount(null);
    }
    const r = moment(now.current, id, new Date());
    set(r.state);
    setChat(null);
    setTab("today");
    setBanner(r.alert);
    void showAlert(r.alert);
  };
  const restart = () => {
    void live.stop();
    sealed.current = "";
    setCount(null);
    set(fresh());
    setSheet(null);
    setChat(null);
    setTab("today");
  };
  const signOut = async () => {
    await stopManagerAlerts();
    const res = await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setProblem("Couldn’t sign you out. Check your connection.");
    try {
      localStorage.removeItem(MANAGER_KEY);
      localStorage.removeItem(KEY); // The next person starts their own day.
    } catch {}
    signIn();
  };

  // ── Calls ──
  const said = (r: CountCallReply): Line => {
    // Nothing to say while they go down the list: what was just written down is shown, to catch a mistake at a glance.
    const just = r.items.filter((i) => r.heard && settled(i) && i.said === r.heard).map((i) => i.na ? `${itemName(i.name, r.lang)}: ${screenWord("na", r.lang).toLowerCase()}` : `${itemName(i.name, r.lang)}, ${unitWord(withUnit(i, i.count!).replace(/^[\d.,]+ ?/, ""), r.lang) ? `${i.count} ${unitWord(withUnit(i, i.count!).replace(/^[\d.,]+ ?/, ""), r.lang)}` : i.count}`);
    const at = Date.now();
    const back = inLanguage(r.answer, r.lang) || (just.length ? `${just.join(". ")}.` : "");
    setLog((l) => [...l, ...(r.heard ? [{ you: true, text: r.heard, at }] : []), ...(back ? [{ you: false, text: back, at }] : [])].slice(-60));
    if (r.answer || just.length) setLine(inLanguage(r.answer, r.lang) || (just.length > 3 ? `Got ${just.length} items` : just.join("\n")));
    const of = (some: typeof r.items) => some.map((i) => `${i.name.toLowerCase()}${i.count == null ? "" : ` ${withUnit(i, i.count)}`}`).join(", ") || "nothing";
    const note = `Counted so far: ${of(r.items.filter((i) => i.count != null))}. Not counted yet: ${of(r.items.filter((i) => !settled(i)))}. Not here today: ${of(r.items.filter((i) => i.na))}.`;
    const how = r.ask ? inLanguage(r.ask.say, r.lang) : "";
    const ask = r.ask ? { answer: how, sig: r.lang === "en" ? r.ask.sig : "", said: () => setLog((l) => [...l, { you: false, text: how, at: Date.now() }].slice(-60)) } : undefined;
    return { ask, answer: inLanguage(r.answer, r.lang), sig: r.lang === "en" ? r.sig : "", lang: r.lang, end: r.end, listing: r.listing, loose: r.loose, note };
  };
  /** Begins a new count when none is waiting, without the alert that announces one, and goes straight into it. */
  const begin = (how?: "voice" | "call") => {
    void live.stop();
    sealed.current = "";
    setCount(null);
    set(moment(now.current, "count", new Date()).state);
    if (how === "voice") open("stock", true);
    if (how === "call") talk("stock");
  };
  const talk = (id: "stock" | "shifts" | "deliveries") => {
    setNoMic(null);
    setAfter(null);
    // Once on this phone: the browser is about to ask.
    if (id === "stock" && newMic.current) {
      newMic.current = false;
      return setAllowing(true);
    }
    setAllowing(false);
    setLog([]);
    setProblem("");
    setSheet(null);
    setLine("");
    setCalling(id);
    let last: CountCallReply | null = null;
    const remember = (r: CountCallReply) => said((last = r));
    const over = (why: "you" | "end" | "mic" | "lost", seconds: number, message?: string) => {
      setCalling(null);
      setFixing(null);
      if (why === "mic") return setNoMic(id);
      // Something was counted: what comes next is a screen of its own. The chat has it too.
      const counted = id === "stock" && !!last?.items.some(settled);
      if (counted) {
        setChat(null);
        setAfter({ why: why === "lost" ? "lost" : "ended", seconds });
      } else open(id, false, false);
      apply({ do: "called", chat: id, seconds });
      if (id === "stock" && last) follow(apply({ do: "counted", call: true, reply: last }));
      if (why === "lost") setProblem(`The call dropped. ${message ?? "What you said is saved."}`);
    };
    if (id === "stock") {
      liveCount.current = remember;
      return call.start(async () => remember(await counting("start")), async (s) => ("voice" in s && s.voice ? remember(await counting("voice", { text: s.text })) : "ask" in s && s.ask ? { answer: (await counting("ask", { text: s.text })).answer, sig: "", end: false } : remember(await counting("say", { ...s } as Record<string, string | Blob>))), over, now.current.outlet);
    }
    call.start(
      async () => {
        const q = openAsk(now.current, id);
        const text = q?.text ?? `Hi ${first(now.current)}. What do you need?`;
        setLine(text);
        const list = (q?.rows ?? []).flatMap((r) => ("shift" in r ? [`${weekday(r.shift.date)}, ${hoursText(r.shift).replace("–", " to ")}.`] : []));
        return { answer: [text, ...list].join(" "), sig: "", end: false };
      },
      async (s) => {
        if ("voice" in s && s.voice) return { answer: "", sig: "", end: false };
        const text = "text" in s ? s.text : (await ask<{ heard: string }>({ audio: s.audio })).heard;
        if (!text) return { answer: "Sorry, I didn’t catch that.", sig: "", end: false };
        const before = now.current.chats[id].length;
        const e = apply({ do: "text", chat: id, text });
        if (e?.do === "guide") await guide(id, text);
        // On a call the answer comes straight away.
        set(tick(now.current, Date.now() + 2_000));
        const answers = now.current.chats[id].slice(before).filter((m) => m.who === "korefi").map((m) => m.text);
        const bye = !answers.length && /\b(?:bye|that's all|that’s all|no thanks|nothing)\b/i.test(text);
        const answer = answers.join(" ") || (bye ? "Bye." : "Anything else?");
        setLine(answer);
        return { answer, sig: "", end: bye };
      },
      over,
    );
  };
  const liveCount = useRef<(r: CountCallReply) => Line>(said);

  // ── Changing a number ──
  const save = (key: string, qty: number | "na", to: string, packs?: Packs) => {
    setFixing(null);
    const fix = () => counting("fix", qty === "na" ? { key, na: "1" } : { key, qty: String(qty), to, ...(packs && { packs: Object.entries(packs).map((p) => p.join(":")).join(",") }) });
    if (calling) {
      call.hold(false);
      return call.turn(async () => liveCount.current(await fix()));
    }
    setSheet(null);
    open("stock");
    void wait("stock", async () => follow(apply({ do: "counted", reply: await fix() })));
  };
  const item = count?.items.find((i) => i.key === fixing);
  const total = (Object.keys(state.chats) as ChatId[]).reduce((n, c) => n + (locked && c !== "stock" ? 0 : unread(state, c)), 0);
  const toManager = () => (setSheet(null), go("in", () => setManaging(true)));
  const sayTo = (text: string) => sayIn("shifts", text);
  /** After the call: the count waiting to be shared, or just shared, and the one their manager has. */
  const cards = after ? state.chats.stock.filter((m) => m.card) : [];
  const card = cards.at(-1)?.card;
  const asks = after ? state.chats.stock.findLast((m) => m.ask === "count") : undefined;
  const ours = card && (!card.shared || card.shared >= (state.chats.stock.findLast((m) => m.call != null)?.at ?? 0)) ? card : undefined;
  const sharedTo = /Shared with ([^,.]+),/.exec(state.chats.stock.findLast((m) => m.who === "korefi" && /^Shared with /.test(m.text ?? ""))?.text ?? "")?.[1] ?? "";
  const shareNow = () => asks && follow(apply({ do: "tap", chat: "stock", msg: asks.id, choice: "yes" }));
  const finished = () => (setAfter(null), setProblem(""), setTab("today"));
  const listing = calling === "stock" && !!count?.listing;
  const lang = count?.lang ?? "en";
  const odd = calling === "stock" ? count?.items.find((i) => i.odd != null && (!listing || i.key === count.asking)) : undefined;

  const button = (word: Parameters<typeof screenWord>[0], say: string, n?: string) => ({ label: `${screenWord(word, lang)}${n == null ? "" : ` ${n}`}`, say });
  const asked = count?.items.find((i) => i.key === count.asking);
  const sizes = asked?.packs?.sizes;
  const againText = count?.again == null ? undefined : countText(asked ?? {}, count.again);
  const stockChoices = !count ? [] : count.empty ? [button("zero", "Yes"), button("no", "No")] : count.whichSize != null && sizes ? sizes.map((g) => ({ label: `${gramsText(g)} g`, say: `${g} grams` })) : count.again != null ? [button("add", asked?.packs ? "Add it" : `Add ${count.again}`, againText), button("changeTo", asked?.packs ? "Change it" : `Change to ${count.again}`, againText)] : odd ? [button("yes", odd.packs ? "Yes" : `Yes, ${odd.odd}`), button("no", "No")] : listing ? (count.items.some(settled) ? [count.rest ? button("finish", "Finish without the rest") : button("all", "That’s all")] : []) : count.checking ? [button("yes", "Yes, that’s right")] : [];

  return (
    <>
      {managing ? (
        <ManagerApp key={counted?.n} counted={counted?.outlet} onBack={() => go("out", () => setManaging(false))} me={manager ? me : null} owner={me?.gate ? me.name : ""} problem={problem} onSignOut={() => void signOut()} />
      ) : calling === "stock" ? (
        <StockCall call={call} reply={count} choices={stockChoices} log={log} lang={lang} onFix={(k) => (call.hold(true), setFixing(k))} onReport={(what) => keepReport({ what, outlet: state.outlet, last: log.slice(-4) })} />
      ) : allowing ? (
        <AllowMic lang={lang} onGo={() => talk("stock")} onType={() => (setAllowing(false), open("stock"))} onBack={() => setAllowing(false)} />
      ) : after && count ? (
        <AfterCall why={after.why} seconds={after.seconds} reply={count} card={ours} before={cards.at(-2)?.card} to={sharedTo} busy={busy === "stock"} problem={problem} name={first(state)} onShare={() => void shareNow()} onList={() => (setAfter(null), open("stock"))} onResume={() => talk("stock")} onDone={finished} />
      ) : calling ? (
        <CallScreen
          call={call}
          title={chatName(state, calling)}
          art={calling === "shifts" ? "shifts-full" : "inventory-full"}
          line={line}
          choices={openAsk(state, calling)?.choices?.map((c) => c.label)}
        />
      ) : noMic ? (
        <NoMic onRetry={() => talk(noMic)} onType={() => (setNoMic(null), open(noMic))} />
      ) : chat ? (
        <StaffChat
          key={chat.id}
          state={state}
          chat={chat.id}
          busy={busy === chat.id}
          problem={problem}
          sounds={sounds}
          record={chat.record}
          onBack={() => go("out", () => (setChat(null), setProblem(""), setTab("chats")))}
          onCall={() => chat.id !== "team" && talk(chat.id)}
          onTap={(m, choice) => follow(apply({ do: "tap", chat: chat.id, msg: m.id, choice }))}
          onFix={setFixing}
          onTask={(m, i) => void apply({ do: "task", msg: m.id, task: i })}
          onSend={{ text: (t) => sayIn(chat.id, t), voice: (b, n) => sendNote(chat.id, b, n), photo: (f) => sendPhoto(chat.id, f) }}
        />
      ) : (
        <div className={staff.screen} style={signedIn && mayManage ? ({ "--top": "0px" } as CSSProperties) : undefined}>
          {signedIn && mayManage && <ManagerLooking onBack={toManager} />}
          {tab === "today" && <Today state={state} onOpen={open} onCall={() => talk("stock")} onStart={begin} onAsk={sayTo} onShifts={() => setTab("shifts")} />}
          {tab === "shifts" && locked && <BuildingNext title="Shifts" />}
          {tab === "shifts" && !locked && <Shifts state={state} onSay={sayTo} onDayOff={() => setSheet("day-off")} />}
          {tab === "chats" && <Chats state={state} onOpen={open} />}
          {tab === "you" && <You state={state} me={me} alerts={alerts} voice={voice} problem={problem} install={<InstallGuide />} onAlerts={() => setSheet("alerts")} onShifts={() => setTab("shifts")} onHelp={() => open("shifts")} onVoice={() => setSheet("voice")} onPractice={() => setSheet("practice")} onSignOut={() => void signOut()} />}
          <TabBar tabs={STAFF_TABS} tab={tab} badges={{ chats: total }} onTab={(t) => (setTab(t), setProblem(""))} onAsk={() => (locked ? open("stock") : setSheet("ask"))} />
        </div>
      )}
      {banner && !calling && !ringing && (
        <button type="button" className={staff.banner} onClick={() => open(banner.chat)}>
          <Art name={banner.chat === "shifts" || banner.chat === "team" ? "shifts-small" : "inventory-small"} size={38} />
          <span className="flex min-w-0 flex-1 flex-col" role="status">
            <span className="text-[15px] font-medium">{banner.title}</span>
            <span className="text-[14px] text-[#6f6f6f]">{banner.body}</span>
          </span>
        </button>
      )}
      {ringing && <Ringing outlet={state.outlet} onDecline={() => (setRinging(false), void apply({ do: "missed" }), open("shifts"))} onAccept={() => (setRinging(false), talk("shifts"))} />}
      {sheet === "ask" && <AskSheet state={state} onSend={{ text: sayTo, voice: (b, n) => sendNote("shifts", b, n) }} onClose={() => setSheet(null)} />}
      {sheet === "practice" && <PracticeSheet outlet={state.outlet} beforeRestart={sheetIdle} onManager={mayManage ? toManager : undefined} onPick={happens} onRestart={restart} onClose={() => setSheet(null)} />}
      {sheet === "day-off" && <DayOffSheet from={new Date(Date.parse(state.date) + 86_400_000).toISOString().slice(0, 10)} onPick={(iso) => sayTo(dayOffText(iso))} onClose={() => setSheet(null)} />}
      {sheet === "voice" && <VoicePicker who={voice} onPick={(v) => (setVoice(v), keepVoice(v))} onClose={() => setSheet(null)} />}
      {sheet === "alerts" && (
        <Sheet title="Alerts" detail={alerts === "On" ? "On. KoreFi alerts you when there’s something to do." : alerts === "Off" ? "KoreFi only sends an alert when there’s something for you to do." : alerts} onClose={() => setSheet(null)}>
          <p className="text-[15px] text-[#6f6f6f]">In practice you get them while KoreFi is open.</p>
          {alerts === "Off" ? <Button kind="orange" onClick={() => void turnOnAlerts().finally(() => (setAlerts(alertsText()), setSheet(null)))}>Turn on alerts</Button> : <Button kind="glass" onClick={() => setSheet(null)}>Done</Button>}
        </Sheet>
      )}
      {item && count && <Fix key={item.key} item={item} items={count.items} onClose={() => (setFixing(null), call.hold(false))} onSave={save} />}
    </>
  );
}

/** The photo twice: small, to keep in the chat, and bigger, to be read. */
async function shrink(file: Blob): Promise<[string, Blob]> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("That photo didn’t open. Try another one.");
    });
    const at = (most: number) => {
      const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      return c;
    };
    const big = await new Promise<Blob | null>((r) => at(1400).toBlob(r, "image/jpeg", 0.85));
    if (!big) throw new Error("That photo didn’t open. Try another one.");
    return [at(560).toDataURL("image/jpeg", 0.75), big];
  } finally {
    URL.revokeObjectURL(url);
  }
}

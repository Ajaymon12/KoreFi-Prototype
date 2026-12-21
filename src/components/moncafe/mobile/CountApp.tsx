"use client";
// The Inventory agent's stock count on the phone (/mobile): talk to KoreFi or type, check what it heard, done.
// Practice for now, as Nora at Hyde Park. The conversation is worked out on the server (api/moncafe/count-call); the
// count so far is kept on this phone, so a dropped call carries on where it was. Design: Figma 809:7768.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Check, ChevronLeft, Keyboard, Mic, MicOff, Minus, Plus, X } from "lucide-react";
import { asset } from "@/lib/asset";
import { accessText, type Me } from "@/lib/moncafe/people";
import type { CountCallItem, CountCallReply } from "@/lib/moncafe/countCall";
import { DEFAULT_VOICE, VOICES, type VoiceId } from "@/lib/moncafe/countVoices";
import { CountVoice, type Said, type VoicePhase } from "./countVoice";
import { InstallGuide } from "./InstallGuide";
import { Button, Card, css, itemIcon, Notice, RoundButton, Row, Sheet, Wave } from "./phoneParts";
import { loadBank, playLines } from "./voiceBank";

type View = "home" | "call" | "type" | "mic";
type Turn = { who: "you" | "korefi"; text: string };
type Timing = { seconds: number; waits: number[]; voice?: string };
type Kept = { reply: CountCallReply; timing: Timing; day: string };

const KEY = "kf-practice-count";
const VOICE_KEY = "kf-count-voice";
const keptVoice = (): VoiceId => {
  try {
    return VOICES.find((v) => v.id === localStorage.getItem(VOICE_KEY))?.id ?? DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
};
const voiceName = (id: VoiceId) => VOICES.find((v) => v.id === id)!.name;
const today = () => new Date().toDateString();
function kept(): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    return k?.day === today() && k.reply?.state ? k : null;
  } catch {
    return null;
  }
}
const signIn = () => window.location.assign(new URL("/access?next=/mobile", window.location.href));
const amount = (i: CountCallItem, n: number) => `${n}${i.unit ? ` ${n === 1 ? i.unit : i.units}` : ""}`;
const first = (name: string) => name.split(" ")[0];
const Mascot = ({ size }: { size: number }) => (
  // eslint-disable-next-line @next/next/no-img-element -- a small local picture, already the right size
  <img src={asset("/phone/inventory-agent.webp")} alt="" width={size} height={size} className="mx-auto" />
);

export function CountApp() {
  const [saved] = useState(kept);
  const [reply, setReply] = useState<CountCallReply | null>(saved?.reply ?? null);
  const [timing, setTiming] = useState<Timing>(saved?.timing ?? { seconds: 0, waits: [] });
  const [view, setView] = useState<View>("home");
  const [phase, setPhase] = useState<VoicePhase>("thinking");
  const [muted, setMuted] = useState(false);
  const [hearing, setHearing] = useState("");
  const [problem, setProblem] = useState<{ title: string; detail?: string } | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState(keptVoice);
  const [choosing, setChoosing] = useState(false);
  const state = useRef(saved?.reply.state ?? "");
  const voice = useRef<CountVoice | null>(null);

  useEffect(() => () => voice.current?.stop(), []);
  useEffect(() => {
    try {
      if (reply) localStorage.setItem(KEY, JSON.stringify({ reply, timing, day: today() } satisfies Kept));
      else localStorage.removeItem(KEY);
    } catch {} // Private browsing: a dropped call starts again.
  }, [reply, timing]);
  useEffect(() => {
    if (view !== "call") return;
    const t = setInterval(() => setTiming((x) => ({ ...x, seconds: x.seconds + 1 })), 1000);
    return () => clearInterval(t);
  }, [view]);

  const post = async (what: "start" | "say" | "fix" | "end", more: Record<string, string | Blob> = {}): Promise<CountCallReply> => {
    const form = new FormData();
    form.set("do", what);
    form.set("state", state.current);
    for (const [k, v] of Object.entries(more)) form.set(k, v);
    let res: Response;
    try {
      res = await fetch("/api/moncafe/count-call", { method: "POST", body: form, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new Error("Check your connection, then carry on.");
    }
    const r = (await res.json().catch(() => null)) as (CountCallReply & { error?: string; over?: boolean }) | null;
    if (res.status === 401) signIn();
    if (r?.over) forget();
    if (!res.ok || !r) throw new Error(r?.error ?? "KoreFi couldn’t answer. Try again.");
    state.current = r.state;
    setReply(r);
    return r;
  };
  const forget = () => {
    state.current = "";
    setReply(null);
    setTiming({ seconds: 0, waits: [] });
    setTurns([]);
  };

  // ── Talking ──
  const talk = () => {
    voice.current?.stop();
    setProblem(null);
    setHearing("");
    setMuted(false);
    setPhase("thinking");
    setView("call");
    const v: CountVoice = new CountVoice(
      {
        phase: (p) => {
          setPhase(p);
          if (p === "listening") setHearing("");
        },
        hearing: setHearing,
        // A backup that had to step in is what's worth knowing afterwards.
        voice: (whose) => setTiming((t) => ({ ...t, voice: whose === "phone" ? "This phone’s" : whose === "deepgram" ? "Deepgram’s" : (t.voice ?? voiceName(who)) })),
        waited: (s) => setTiming((t) => ({ ...t, waits: [...t.waits, s] })),
        stopped: (why, message) => {
          if (voice.current !== v) return;
          setFixing(null);
          setView(why === "mic" ? "mic" : "home");
          if (why === "lost") setProblem({ title: "The call dropped", detail: message ?? "What you counted is saved" });
        },
      },
      (said: Said) => post("say", { ...said }),
      who,
    );
    voice.current = v;
    void v.start(() => post("start"));
  };
  const hangUp = async () => {
    voice.current?.stop();
    setView("home");
    // Everything has a number: that's the count done. Otherwise it waits to be carried on.
    if (state.current && reply?.done) await post("end").catch(() => {});
  };
  const mute = () => {
    voice.current?.setMuted(!muted);
    setMuted(!muted);
  };

  // ── Typing ──
  const type = async () => {
    voice.current?.stop();
    setProblem(null);
    setView("type");
    if (turns.length) return;
    // Mid-call: carry on from the question just asked.
    if (reply?.answer && !reply.end && view === "call") return setTurns([{ who: "korefi", text: reply.answer }]);
    await typed(() => post("start"));
  };
  const typed = async (ask: () => Promise<CountCallReply>, text?: string) => {
    if (text) setTurns((t) => [...t, { who: "you", text }]);
    setBusy(true);
    setProblem(null);
    try {
      const r = await ask();
      if (r.answer) setTurns((t) => [...t, { who: "korefi", text: r.answer }]);
      if (r.end) setView("home");
    } catch (e) {
      setProblem({ title: "That didn’t go through", detail: (e as Error).message });
    }
    setBusy(false);
  };

  // ── Correcting a number ──
  const open = (key: string) => {
    voice.current?.setMuted(true);
    setFixing(key);
  };
  const closeFix = () => {
    setFixing(null);
    voice.current?.setMuted(muted);
  };
  const save = async (key: string, qty: number, to: string) => {
    closeFix();
    const fix = () => post("fix", { key, qty: String(qty), to });
    if (view === "call") return void voice.current?.turn(fix);
    if (view === "type") return typed(fix);
    await fix().catch((e: Error) => setProblem({ title: "That wasn’t saved", detail: e.message }));
  };

  const pickVoice = (id: VoiceId) => {
    setWho(id);
    try {
      localStorage.setItem(VOICE_KEY, id);
    } catch {} // Private browsing: it lasts until the page closes.
  };
  const voiceRow = (
    <Card>
      <Row title="KoreFi’s voice" value={voiceName(who)} onClick={() => setChoosing(true)} label={`Change KoreFi’s voice, now ${voiceName(who)}`} />
    </Card>
  );

  const items = reply?.items ?? [];
  const item = items.find((i) => i.key === fixing);
  return (
    <main className={`${css.app} fixed inset-0 flex justify-center`}>
      <div className="flex w-full max-w-[430px] flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        {view === "home" && (reply ? <Progress voiceRow={voiceRow} reply={reply} timing={timing} problem={problem} onOpen={open} onTalk={talk} onType={type} onAgain={forget} /> : <Start voiceRow={voiceRow} problem={problem} onTalk={talk} onType={type} />)}
        {view === "call" && <Call reply={reply} phase={phase} muted={muted} hearing={hearing} onOpen={open} onSay={(t) => (setHearing(t), voice.current?.say(t))} onMute={mute} onType={type} onHangUp={hangUp} onInterrupt={() => voice.current?.interrupt()} />}
        {view === "type" && <Typing reply={reply} turns={turns} busy={busy} problem={problem} onSay={(t) => typed(() => post("say", { text: t }), t)} onBack={hangUp} onTalk={talk} />}
        {view === "mic" && (
          <>
            <PageHeader onBack={() => setView("home")} />
            <div className="flex-1 overflow-y-auto px-6 pt-2 text-center">
              <Mascot size={136} />
              <h1 className="mt-3 text-[26px] leading-tight font-medium text-[#1f1c1a]">KoreFi can’t hear you</h1>
              <p className="mt-2 text-[16px] text-[#6f6f6f]">Your microphone is off for KoreFi. Turn it on in your phone’s settings, or type the count.</p>
            </div>
            <div className={`${css.bottom} flex flex-col gap-2.5`}>
              <Button kind="orange" onClick={talk}>Try again</Button>
              <Button kind="glass" onClick={type}>Type instead</Button>
            </div>
          </>
        )}
      </div>
      {item && <Fix key={item.key} item={item} items={items} onClose={closeFix} onSave={save} />}
      {choosing && <VoicePicker who={who} onPick={pickVoice} onClose={() => setChoosing(false)} />}
    </main>
  );
}

function HomeHeader({ title, detail, person }: { title: string; detail: string; person: string }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-[22px] leading-tight font-medium text-[#1f1c1a]">{title}</h1>
        <p className="text-[14px] text-[#6f6f6f]">{detail}</p>
      </div>
      <RoundButton aria-label="Your account" className="text-[13px] font-medium" onClick={() => setOpen(true)}>
        {person.split(" ").map((w) => w[0]).join("")}
      </RoundButton>
      {open && <Account onClose={() => setOpen(false)} />}
    </header>
  );
}

/** Who is signed in on this phone (the count itself is practice, as Nora), and signing out. */
function Account({ onClose }: { onClose: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let on = true;
    fetch("/api/moncafe/me")
      .then(async (r) => (r.ok ? ((await r.json()) as Me) : Promise.reject(new Error())))
      .then((m) => on && setMe(m))
      .catch(() => on && setProblem("Couldn’t check who is signed in. Try again."));
    return () => {
      on = false;
    };
  }, []);
  const signOut = async () => {
    const res = await fetch("/api/access", { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setProblem("Couldn’t sign you out. Check your connection.");
    try {
      localStorage.removeItem(KEY); // The next person starts their own count.
    } catch {}
    signIn();
  };
  return (
    <Sheet title={me?.name ?? "Your account"} detail={me ? me.email || accessText(me) : undefined} onClose={onClose}>
      {me?.email && <p className="text-[15px]">{accessText(me)}</p>}
      {problem && <Notice title={problem} />}
      {me?.gate && <Button kind="glass" onClick={() => void signOut()}>Sign out</Button>}
    </Sheet>
  );
}
const PageHeader = ({ onBack }: { onBack: () => void }) => (
  <header className="grid grid-cols-[44px_1fr_44px] items-center px-4 py-3">
    <RoundButton aria-label="Back" onClick={onBack}>
      <ChevronLeft size={22} />
    </RoundButton>
    <p className="text-center text-[16px] font-medium">Stock count</p>
  </header>
);

function Start({ voiceRow, problem, onTalk, onType }: { voiceRow: ReactNode; problem: { title: string; detail?: string } | null; onTalk: () => void; onType: () => void }) {
  return (
    <>
      <HomeHeader title="Hi Nora" detail="Practice count at Hyde Park" person="Nora Kim" />
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-2 pb-4">
        {problem && <Notice {...problem} />}
        <div className="pb-3 text-center">
          <Mascot size={168} />
          <h2 className="mt-2 text-[30px] leading-[1.2] font-medium tracking-[-0.02em] text-balance text-[#1f1c1a]">Time to count the stock</h2>
          <p className="mt-2 text-[16px] text-[#6f6f6f]">Walk the shelves and say what you see.</p>
        </div>
        <Card title="7 items" aside="About 3 min">
          <Row icon={itemIcon("milk")} title="Milk" detail="Whole milk, oat milk" />
          <Row icon={itemIcon("coffee")} title="Coffee" detail="Espresso beans, matcha" />
          <Row icon={itemIcon("bakery")} title="Bakery and produce" detail="Croissants, avocados" />
        </Card>
        {voiceRow}
        <InstallGuide />
      </div>
      <div className={`${css.bottom} flex flex-col gap-2.5`}>
        <Button kind="orange" onClick={onTalk}>
          <Mic size={20} /> Talk to KoreFi
        </Button>
        <Button kind="glass" onClick={onType}>Type instead</Button>
      </div>
    </>
  );
}

/** The home screen once a count has started: what's left and what's saved, or the finished count. */
function Progress({ voiceRow, reply, timing, problem, onOpen, onTalk, onType, onAgain }: { voiceRow: ReactNode; reply: CountCallReply; timing: Timing; problem: { title: string; detail?: string } | null; onOpen: (key: string) => void; onTalk: () => void; onType: () => void; onAgain: () => void }) {
  const counted = reply.items.filter((i) => i.count != null);
  const left = reply.items.filter((i) => i.count == null);
  const over = reply.done && reply.end;
  const average = timing.waits.length ? timing.waits.reduce((a, b) => a + b, 0) / timing.waits.length : 0;
  const minutes = `${Math.floor(timing.seconds / 60)}:${String(timing.seconds % 60).padStart(2, "0")}`;
  const row = (i: CountCallItem, done: boolean) => (
    <Row key={i.key} icon={itemIcon(i.name)} title={i.name} detail={i.was != null ? `You changed this from ${i.was}` : undefined} value={amount(i, i.count!)} done={done} onClick={() => onOpen(i.key)} label={`Change ${i.name}, ${amount(i, i.count!)}`} />
  );
  return (
    <>
      <HomeHeader title={over ? `All ${counted.length} counted` : `Hi ${first(reply.person)}`} detail={over ? "Practice, so nothing was sent" : `Practice count at ${reply.outlet}`} person={reply.person} />
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-2 pb-4">
        {problem && <Notice {...problem} />}
        {!!left.length && (
          <Card title="Still to count" aside={String(left.length)}>
            {left.map((i) => (
              <Row key={i.key} icon={itemIcon(i.name)} title={i.name} value={i.odd != null ? `${i.odd}?` : "Not counted"} muted={i.odd == null} />
            ))}
          </Card>
        )}
        {!!counted.length && (
          <Card {...(left.length ? { title: "Saved", aside: `${counted.length} of ${reply.items.length}` } : {})}>{counted.map((i) => row(i, !!left.length))}</Card>
        )}
        {over && (
          <>
            <p className="px-0.5 text-[14px] text-[#6f6f6f]">Wrong number? Tap it, or tell KoreFi.</p>
            {reply.summary && (
              <Card title="What the manager would get">
                <p className="py-3 text-[15px] leading-normal">{reply.summary.manager.replace("📞 ", "")}</p>
              </Card>
            )}
            {!!timing.waits.length && (
              <Card title="How the call went">
                <Row title="Call length" value={minutes} />
                <Row title="Time to answer, average" value={`${average.toFixed(1)} s`} />
                <Row title="KoreFi’s voice" value={timing.voice ?? "Not heard"} />
                <Row title="Slowest answer" value={`${Math.max(...timing.waits).toFixed(1)} s`} />
              </Card>
            )}
          </>
        )}
        {voiceRow}
        <InstallGuide />
      </div>
      <div className={`${css.bottom} flex flex-col gap-2.5`}>
        <Button kind={over ? "glass" : "orange"} onClick={onTalk}>
          <Mic size={20} /> {over ? "Talk to KoreFi" : "Carry on"}
        </Button>
        <div className="flex gap-2.5">
          {!over && (
            <Button kind="glass" onClick={onType}>Type instead</Button>
          )}
          <Button kind="glass" onClick={onAgain}>{over ? "Practice again" : "Start over"}</Button>
        </div>
      </div>
    </>
  );
}

/** What KoreFi thinks was meant when it heard ten times too many: "one fifty" for "fifteen". */
const likely = (n: number) => (n >= 100 && n % 10 === 0 ? n / 10 : null);

function Call({ reply, phase, muted, hearing, onOpen, onSay, onMute, onType, onHangUp, onInterrupt }: { reply: CountCallReply | null; phase: VoicePhase; muted: boolean; hearing: string; onOpen: (key: string) => void; onSay: (t: string) => void; onMute: () => void; onType: () => void; onHangUp: () => void; onInterrupt: () => void }) {
  const items = reply?.items ?? [];
  const counted = items.filter((i) => i.count != null).sort((a, b) => b.at - a.at);
  const odd = items.find((i) => i.odd != null);
  const now = muted && phase === "listening" ? "off" : phase;
  const status = { off: "Microphone off", listening: "Listening", thinking: reply ? "One moment" : "Connecting", speaking: "" }[now];
  const maybe = odd?.odd != null ? likely(odd.odd) : null;
  const checking = !!reply?.checking;
  return (
    <>
      <PageHeader onBack={onHangUp} />
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
        {checking ? (
          <div>
            <h1 className="text-[28px] leading-[1.2] font-medium tracking-[-0.02em] text-[#1f1c1a]">Is everything right?</h1>
            <p aria-live="polite" className="mt-1 text-[16px] text-[#6f6f6f]">{hearing ? `“${hearing}”` : reply.answer || "Say yes, or tell me what to change."}</p>
            <div className="mt-2 flex items-center gap-3">
              <Wave phase={now} />
              <span className="text-[13px] text-[#6f6f6f]">{status}</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <button type="button" aria-label="Skip to my turn" disabled={phase !== "speaking"} onClick={onInterrupt}>
              <Mascot size={120} />
            </button>
            <Wave phase={now} />
            <p aria-live="polite" className="min-h-[34px] text-[26px] leading-[1.25] font-medium tracking-[-0.02em] text-balance text-[#1f1c1a]">{reply?.answer ?? ""}</p>
            <div className="flex min-h-[37px] items-center">{hearing ? <p className={css.bubble}>“{hearing}”</p> : <p role="status" className="text-[14px] text-[#6f6f6f]">{status}</p>}</div>
            {odd && phase !== "thinking" && (
              <div className="flex gap-2">
                <button type="button" className={css.choice} onClick={() => onSay("Yes")}>{`Yes, ${odd.odd}`}</button>
                <button type="button" className={css.choice} onClick={() => onSay(maybe != null ? `No, ${maybe}` : "No")}>{maybe != null ? `No, ${maybe}` : "No"}</button>
              </div>
            )}
          </div>
        )}
        {checking ? (
          <Card>
            {items.map((i) => (
              <Row key={i.key} icon={itemIcon(i.name)} title={i.name} detail={i.was != null ? `You changed this from ${i.was}` : undefined} value={i.count != null ? amount(i, i.count) : "Not counted"} onClick={() => onOpen(i.key)} label={`Change ${i.name}`} />
            ))}
          </Card>
        ) : (
          !!items.length && (
            <Card title={`${counted.length} of ${items.length} counted`}>
              <div className="flex gap-1 pt-3 pb-1" aria-hidden>
                {items.map((i, n) => (
                  <span key={i.key} className={`h-[5px] flex-1 rounded-full ${n < counted.length ? "bg-[#f76808]" : "bg-[#e9e5e2]"}`} />
                ))}
              </div>
              {odd && <Row icon={itemIcon(odd.name)} title={odd.name} detail="Checking with you" value={`${odd.odd}?`} />}
              {counted.map((i) => (
                <Row key={i.key} icon={itemIcon(i.name)} title={i.name} value={amount(i, i.count!)} done onClick={() => onOpen(i.key)} label={`Change ${i.name}`} />
              ))}
            </Card>
          )
        )}
      </div>
      <div className={css.bottom}>
        {checking && (
          <Button kind="orange" disabled={phase === "thinking"} onClick={() => onSay("Yes")} className="mb-3">Yes, that’s right</Button>
        )}
        <div className={css.dock}>
          <RoundButton aria-label="Type instead" className={css.big} onClick={onType}>
            <Keyboard size={24} />
          </RoundButton>
          <RoundButton aria-label={muted ? "Turn the microphone on" : "Turn the microphone off"} aria-pressed={muted} className={`${css.big} ${muted ? css.off : ""}`} onClick={onMute}>
            {muted ? <MicOff size={24} /> : <Mic size={24} />}
          </RoundButton>
          <RoundButton aria-label="End the call" className={`${css.big} ${css.end}`} onClick={onHangUp}>
            <X size={24} />
          </RoundButton>
        </div>
      </div>
    </>
  );
}

function Typing({ reply, turns, busy, problem, onSay, onBack, onTalk }: { reply: CountCallReply | null; turns: Turn[]; busy: boolean; problem: { title: string; detail?: string } | null; onSay: (t: string) => void; onBack: () => void; onTalk: () => void }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces: newer browsers return a promise from this, which React would take for a clean-up.
    void end.current?.scrollIntoView({ block: "end" });
  }, [turns, busy, problem]);
  const counted = reply?.items.filter((i) => i.count != null).length ?? 0;
  const send = (t: string) => {
    if (!t.trim() || busy) return;
    setText("");
    onSay(t.trim());
  };
  return (
    <>
      <PageHeader onBack={onBack} />
      {reply && <p className="px-4 pb-2 text-center text-[14px] text-[#6f6f6f]">{counted} of {reply.items.length} counted</p>}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 pt-1 pb-4" aria-live="polite">
        {turns.map((t, i) =>
          t.who === "you" ? (
            <p key={i} className={`${css.bubble} ml-auto max-w-[80%]`}>{t.text}</p>
          ) : (
            <div key={i} className="flex gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small local picture */}
              <img src={asset("/phone/inventory-face.webp")} alt="KoreFi" width={36} height={36} className="size-9 shrink-0" />
              <p className="pt-1.5 text-[16px] leading-[1.45]">{t.text}</p>
            </div>
          ),
        )}
        {busy && <p role="status" className="pl-[46px] text-[14px] text-[#6f6f6f]">One moment</p>}
        {reply?.checking && !busy && (
          <Card>
            {reply.items.map((i) => (
              <Row key={i.key} icon={itemIcon(i.name)} title={i.name} value={i.count != null ? amount(i, i.count) : "Not counted"} />
            ))}
          </Card>
        )}
        {reply?.checking && !busy && (
          <Button kind="dark" onClick={() => send("Yes")}>Yes, that’s right</Button>
        )}
        {problem && <Notice {...problem} />}
        <div ref={end} />
      </div>
      <form
        className={css.bottom}
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <div className={css.composer}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a number" aria-label="Your count" autoComplete="off" enterKeyHint="send" maxLength={500} />
          {text.trim() ? (
            <button type="submit" aria-label="Send" disabled={busy} className={`${css.round} ${css.dark} border-0`}>
              <ArrowUp size={20} />
            </button>
          ) : (
            <button type="button" aria-label="Talk instead" onClick={onTalk} className="grid size-11 place-items-center">
              <Mic size={24} />
            </button>
          )}
        </div>
      </form>
    </>
  );
}

/** Change one number: the amount, singles or cases, and which item it was for. */
function Fix({ item, items, onClose, onSave }: { item: CountCallItem; items: CountCallItem[]; onClose: () => void; onSave: (key: string, qty: number, to: string) => void }) {
  const [n, setN] = useState(String(item.count ?? 0));
  const [cases, setCases] = useState(false);
  const [to, setTo] = useState(item.key);
  const target = items.find((i) => i.key === to)!;
  // "Milk" or "croissants" could have been either one.
  const word = (i: CountCallItem) => i.name.toLowerCase().split(" ").at(-1);
  const alike = items.filter((i) => word(i) === word(item));
  const qty = Number(n);
  const good = n.trim() !== "" && Number.isFinite(qty) && qty >= 0;
  const step = (d: number) => setN(String(Math.max(0, Math.round(((Number(n) || 0) + d) * 10) / 10)));
  const singles = target.units ? target.units[0].toUpperCase() + target.units.slice(1) : "Each";
  return (
    <Sheet title={target.name} detail={item.said ? `KoreFi heard “${item.said}”` : undefined} onClose={onClose}>
      <div className="flex items-center justify-between">
        <RoundButton aria-label="One less" className={css.big} onClick={() => step(-1)}>
          <Minus size={24} />
        </RoundButton>
        <input value={n} onChange={(e) => setN(e.target.value.replace(",", "."))} onFocus={(e) => e.target.select()} inputMode="decimal" aria-label="How many" className="w-40 bg-transparent text-center text-[48px] leading-tight font-medium text-[#1f1c1a] outline-none" />
        <RoundButton aria-label="One more" className={css.big} onClick={() => step(1)}>
          <Plus size={24} />
        </RoundButton>
      </div>
      {target.pack > 1 && (
        <Choices label="Counted in" options={[[singles, !cases, () => setCases(false)], [`Cases of ${target.pack}`, cases, () => setCases(true)]]} />
      )}
      {alike.length > 1 && <Choices label="Which item?" options={alike.map((i) => [i.name, to === i.key, () => setTo(i.key)])} />}
      <Button kind="dark" disabled={!good} onClick={() => onSave(item.key, cases && target.pack > 1 ? qty * target.pack : qty, to)}>Save</Button>
    </Sheet>
  );
}

/** Tap a voice to choose it and hear it. */
function VoicePicker({ who, onPick, onClose }: { who: VoiceId; onPick: (id: VoiceId) => void; onClose: () => void }) {
  const ctx = useRef<AudioContext | null>(null);
  const sounds = useRef<AudioBufferSourceNode[]>([]);
  const latest = useRef<VoiceId | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(
    () => () => {
      latest.current = null;
      void ctx.current?.close();
      ctx.current = null;
    },
    [],
  );
  const pick = async (id: VoiceId) => {
    onPick(id);
    latest.current = id;
    setFailed(false);
    sounds.current.forEach((s) => s.stop());
    sounds.current = [];
    // Made inside the tap, or phones keep it silent.
    const c = (ctx.current ??= new AudioContext());
    void c.resume();
    try {
      const bank = await loadBank(c, id);
      if (latest.current === id) sounds.current = playLines(c, bank, ["Hi Nora.", "Let's count Hyde Park.", "How many gallons of whole milk?"]).sounds;
    } catch {
      if (latest.current === id) setFailed(true);
    }
  };
  return (
    <Sheet title="KoreFi’s voice" detail="Tap one to choose it and hear it" onClose={onClose}>
      <div role="group" aria-label="Voices" className={css.rows}>
        {VOICES.map((v) => (
          <button key={v.id} type="button" aria-pressed={who === v.id} onClick={() => pick(v.id)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[15px] leading-[1.4] font-medium">{v.name}</span>
              <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{v.detail}</span>
            </span>
            {who === v.id && <Check size={18} className="shrink-0 text-[#f76808]" aria-hidden />}
          </button>
        ))}
      </div>
      {failed && <Notice title="That voice didn’t play" detail="Check your connection, then tap it again" />}
      <Button kind="dark" onClick={onClose}>Done</Button>
    </Sheet>
  );
}

const Choices = ({ label, options }: { label: string; options: [string, boolean, () => void][] }) => (
  <div role="group" aria-label={label} className="flex flex-col gap-2">
    <p className="text-[14px] text-[#6f6f6f]">{label}</p>
    <div className="flex flex-wrap gap-2">
      {options.map(([text, on, pick]) => (
        <button key={text} type="button" aria-pressed={on} onClick={pick} className={css.choice}>
          {text}
        </button>
      ))}
    </div>
  </div>
);

"use client";
// Calls in the staff phone app: KoreFi ringing, and talking to KoreFi (the stock count, or anything else). The voice
// itself is countVoice. Design: Figma "Staff" 2.4 (887:42641) and 4.3 (884:30501).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronLeft, Keyboard, Mic, MicOff, Phone, X } from "lucide-react";
import { asset } from "@/lib/asset";
import { countText, isLow, settled, zonesOf, type CountCallReply } from "@/lib/moncafe/countCall";
import { itemName, screenWord, unitWord, zoneName, type Lang } from "@/lib/moncafe/languages";
import { countsIn } from "@/lib/moncafe/spoken";
import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { CountVoice, type Line, type Said, type VoicePhase } from "./countVoice";
import { keptHearing, keptLang, keptVoice } from "./countSheets";
import { LiveVoice } from "./liveVoice";
import { Button, css, RoundButton, Wave } from "./phoneParts";
import { Art, length, Picture, staff, type ArtName } from "./staffParts";

/** `ended`: they hung up, KoreFi finished, the microphone is off, or it dropped. */
type Ended = (why: "you" | "end" | "mic" | "lost", seconds: number, message?: string) => void;

/** A call in progress. `start` has to run inside a tap: phones only let a page speak or listen after one. */
export function useCall() {
  const [on, setOn] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>("thinking");
  const [muted, setMuted] = useState(false);
  const [hearing, setHearing] = useState("");
  const [spoken, setSpoken] = useState("");
  const [signal, setSignal] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const voice = useRef<CountVoice | LiveVoice | null>(null);
  const over = useRef<(why: Parameters<Ended>[0], message?: string) => void>(() => {});
  useEffect(() => () => voice.current?.stop(), []);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
  const start = (first: () => Promise<Line>, say: (said: Said) => Promise<Line>, ended: Ended, outlet = "") => {
    voice.current?.stop();
    setMuted(false);
    setHearing("");
    setSpoken("");
    setSeconds(0);
    setSignal(true);
    setPhase("thinking");
    setOn(true);
    const began = Date.now();
    const events: ConstructorParameters<typeof CountVoice>[0] = {
      phase: (p) => {
        setPhase(p);
        if (p === "listening") setHearing("");
      },
      hearing: (t) => {
        setHearing(t);
        setSpoken(""); // Their turn: KoreFi's last answer goes.
      },
      saying: setSpoken,
      signal: setSignal,
      voice: () => {},
      waited: () => {},
      stopped: (why, message) => over.current(why, message),
    };
    const model = keptHearing();
    const recorded = (m: typeof model) => new CountVoice(events, say, keptVoice(), m, keptLang());
    const v: CountVoice | LiveVoice = model === "live" ? new LiveVoice(events, say, () => recorded("free"), outlet) : recorded(model);
    voice.current = v;
    over.current = (why, message) => {
      if (voice.current !== v) return;
      voice.current = null;
      v.stop();
      setOn(false);
      ended(why, Math.round((Date.now() - began) / 1000), message);
    };
    void v.start(first);
  };
  const mute = () => {
    voice.current?.setMuted(!muted);
    setMuted(!muted);
  };
  return {
    on,
    phase,
    muted,
    hearing,
    spoken,
    signal,
    seconds,
    start,
    mute,
    hangUp: () => over.current("you"),
    interrupt: () => voice.current?.interrupt(),
    /** `shown`: the button's own words, in their language. */
    say: (t: string, shown = t) => (setHearing(shown), void voice.current?.say(t)),
    turn: (ask: () => Promise<Line>) => void voice.current?.turn(ask),
    /** While a pop-up is open. */
    hold: (held: boolean) => voice.current?.setMuted(held || muted),
  };
}
type Live = ReturnType<typeof useCall>;

export function CallScreen({ call, title, art, line, choices = [], small, lang = "en", children }: { call: Live; title: string; art: ArtName; line: string; choices?: (string | { label: string; say: string })[]; lang?: Lang; /** More room for the list below. */ small?: boolean; children?: ReactNode }) {
  const shown = call.spoken || line;
  const now = call.muted && call.phase === "listening" ? "off" : call.phase;
  const status = { off: "Microphone off", listening: screenWord("listening", lang), thinking: line ? "One moment" : "Connecting", speaking: "" }[now];
  const answers = !!choices.length && call.phase !== "thinking" && (
    <div className={`${staff.choices} mx-auto ${choices.length === 2 && small ? staff.pair : ""}`}>
      {choices.map((c) => (typeof c === "string" ? { label: c, say: c } : c)).map((c) => (
        <button key={c.label} type="button" className={staff.choice} onClick={() => call.say(c.say, c.label)}><span>{c.label}</span></button>
      ))}
    </div>
  );
  return (
    <div lang={lang} className={`${staff.screen} ${staff.chat} ${staff.rise} ${small ? staff.short : ""}`} style={{ backgroundImage: `url(${asset("/phone/chat-background.svg")})`, paddingTop: "env(safe-area-inset-top)" }}>
      <header className="grid grid-cols-[44px_1fr_44px] items-center px-4 pt-2">
        <RoundButton aria-label="End the call and go to the chat" onClick={call.hangUp}>
          <ChevronLeft size={22} />
        </RoundButton>
        <div className="text-center">
          <h1 className="text-[17px] leading-[22px] font-medium">{title}</h1>
          <p className="text-[13px] leading-[18px] text-[#6f6f6f]">{length(call.seconds)}</p>
        </div>
      </header>
      <div className={`${small ? "min-h-0 flex-1" : `${staff.scroll} pb-3`} flex flex-col gap-3 px-4 pt-2`}>
        <div className="flex shrink-0 flex-col items-center gap-2 px-2 text-center">
          <button type="button" data-art aria-label="Skip to my turn" disabled={call.phase !== "speaking"} onClick={call.interrupt}>
            <Art name={art} size={small ? 84 : children ? 140 : 164} />
          </button>
          <Wave phase={now} />
          {!call.signal && <p role="status" className="rounded-[12px] bg-[#fff3d6] px-3 py-1.5 text-[14px] leading-5 text-[#6b4a00]">{screenWord("offline", lang)}</p>}
          <p aria-live="polite" data-line className="min-h-8 text-[26px] leading-8 font-medium text-balance whitespace-pre-line">{shown}</p>
          <div className="flex min-h-10 items-center">{call.hearing ? <p className="rounded-[18px_18px_4px_18px] border border-[#ffd6b8] bg-[#ffe8d6] px-3.5 py-[9px] text-[16px] leading-5">{call.hearing}</p> : <p role="status" className="text-[14px] text-[#6f6f6f]">{status}</p>}</div>
        </div>
        {!small && answers}
        {/* What KoreFi said stays in sight; only the list scrolls. */}
        {children && <div className={small ? `${staff.scroll} rounded-[20px]` : "mt-auto"}>{children}</div>}
      </div>
      <div className="flex flex-col gap-2 pt-2" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}>
        {/* Over a long list, the answers stay in reach. */}
        {small && answers}
        <div className={css.dock}>
          <RoundButton aria-label="Type instead" className={css.big} onClick={call.hangUp}><Keyboard size={24} strokeWidth={1.75} /></RoundButton>
          <RoundButton aria-label={call.muted ? "Turn the microphone on" : "Turn the microphone off"} aria-pressed={call.muted} className={`${css.big} ${call.muted ? css.off : ""}`} onClick={call.mute}>
            {call.muted ? <MicOff size={24} strokeWidth={1.75} /> : <Mic size={24} strokeWidth={1.75} />}
          </RoundButton>
          <RoundButton aria-label="End the call" className={`${css.big} ${css.end}`} onClick={call.hangUp}><X size={24} /></RoundButton>
        </div>
      </div>
    </div>
  );
}

/** Every item, with its number once it's counted. The one being asked about is outlined. `hearing`: numbers show while they're still being said. */
export function CountCard({ reply, hearing, onOpen }: { reply: CountCallReply; hearing: string; onOpen: (key: string) => void }) {
  const { lang } = reply;
  // A second number for something counted may be more of it, so that one waits for the server.
  // The server's number takes over once it has these words.
  const soon = hearing && hearing.trim() !== reply.heard ? countsIn(hearing, COUNT_ITEMS, reply.whichSize == null ? reply.asking : "", reply.lang) : {};
  // What they're saying is which pack size: the server puts the two together.
  if (reply.whichSize != null) delete soon[reply.asking];
  const items = reply.items.map((i) => (i.key in soon && i.count == null ? { ...i, count: soon[i.key], odd: null, na: false } : i));
  const left = items.filter((i) => !settled(i));
  // Only at the end: until then it would interrupt.
  const low = left.length ? [] : items.filter(isLow);
  // The item in KoreFi's question. "Milk" is also in "oat milk", so the longest name wins.
  const asked = items.find((i) => i.key === reply.asking) ?? (reply.listing ? undefined : [...left].sort((a, b) => b.name.length - a.name.length).find((i) => reply.answer.toLowerCase().includes(i.name.toLowerCase())));
  return (
    <section className={staff.counted}>
      <div className="mb-3.5 flex items-baseline justify-between">
        <h2 className="text-[17px] leading-[22px] font-medium">{screenWord(left.length ? "title" : "counted", lang)}</h2>
        {!left.length && <span className="text-[15px] text-[#6f6f6f]">{screenWord("change", lang)}</span>}
      </div>
      {!!low.length && <p className="-mt-2 mb-3 text-[14px] leading-[18px] text-[#b84a06]">{screenWord("low", lang)}: {low.map((i) => itemName(i.name, lang).toLowerCase()).join(", ")}</p>}
      {/* Small zones share a row. Once they've said that's all, what's left comes first. */}
      <div className="grid grid-cols-4 gap-x-2 gap-y-3">
        {zonesOf(items, reply.rest).map((z) => {
          const wide = Math.min(z.items.length, 4);
          return (
            <div key={z.zone} role="group" aria-label={`${z.zone}${z.done ? ", done" : ""}`} style={{ gridColumn: `span ${wide}` }}>
              <h3 className="mb-2.5 flex h-[18px] items-center justify-center gap-1 rounded-full bg-[#f6f3f0] px-1 text-[12px] font-medium whitespace-nowrap text-[#6f6f6f]">
                {zoneName(z.zone, lang)}
                {z.done && <Check size={12} strokeWidth={2.5} className="shrink-0 text-[#2f7d43]" aria-hidden />}
              </h3>
              <div className="grid gap-x-2 gap-y-3" style={{ gridTemplateColumns: `repeat(${wide}, minmax(0, 1fr))` }}>
                {z.items.map((i) => {
                  const now = i === asked;
                  const n = i.count ?? i.odd;
                  const blank = n == null && !i.na;
                  return (
                    <button key={i.key} type="button" aria-label={i.na ? `${i.name}, not today. Change it` : n == null ? `${i.name}, not counted yet. Type it` : `Change ${i.name}, ${countText(i, n)}${i.odd != null ? ", KoreFi will check this one" : ""}`} onClick={() => onOpen(i.key)} className="flex flex-col items-center gap-1 self-start">
                      <span className={staff.slot} data-now={now || undefined} data-left={i.na || (blank && !now && !reply.listing) || undefined}>
                        <Picture name={i.name} size={42} />
                        {n != null && <span className={staff.number} data-odd={i.odd != null || undefined}>{countText(i, n)}</span>}
                      </span>
                      <span className={`text-center text-[13px] leading-[18px] ${now ? "font-medium text-[#b84a06]" : blank && !reply.listing ? "text-[#6f6f6f]" : ""}`}>{itemName(i.name, lang)}</span>
                      {(i.na || i.units || i.size) && <span className="-mt-0.5 text-center text-[12px] leading-4 text-[#6f6f6f]">{i.na ? screenWord("na", lang) : i.packs ? screenWord("sizes", lang).replace("2", String(i.packs.sizes.length)) : i.size ? `${unitWord(i.unit || "each", lang)}, ${i.size}` : unitWord(i.units, lang)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function Ringing({ outlet, onDecline, onAccept }: { outlet: string; onDecline: () => void; onAccept: () => void }) {
  useEffect(() => {
    const buzz = () => void navigator.vibrate?.([400, 200, 400]);
    buzz();
    const t = setInterval(buzz, 2500);
    // Rings out like a phone does.
    const stop = setTimeout(onDecline, 40_000);
    return () => (clearInterval(t), clearTimeout(stop), void navigator.vibrate?.(0));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rings once
  }, []);
  return (
    <div role="dialog" aria-label="KoreFi is calling" className={`${staff.screen} ${staff.ringing} ${staff.rise} z-10 items-center justify-between`} style={{ paddingTop: "max(env(safe-area-inset-top), 40px)", paddingBottom: "max(env(safe-area-inset-bottom), 60px)" }}>
      <div className="pt-14 text-center">
        <h1 className="text-[36px] leading-[44px] font-medium">KoreFi</h1>
        <p className="mt-1.5 text-[18px] leading-6">Mon’ Cafe, {outlet}</p>
      </div>
      <Art name="shifts-full" size={200} />
      <div className="flex w-full justify-between px-[62px]">
        <button type="button" autoFocus className={staff.answer} onClick={onDecline}><span className="bg-[#d92d2d]"><X size={32} aria-hidden /></span>Decline</button>
        <button type="button" className={staff.answer} onClick={onAccept}><span className="bg-[#2fa84f]"><Phone size={30} strokeWidth={1.75} aria-hidden /></span>Accept</button>
      </div>
    </div>
  );
}

export function NoMic({ onRetry, onType }: { onRetry: () => void; onType: () => void }) {
  return (
    <div className={`${staff.screen} justify-between`} style={{ paddingTop: "calc(env(safe-area-inset-top) + 80px)" }}>
      <div className="flex flex-col items-center px-6 text-center">
        <Art name="inventory-full" size={136} />
        <h1 className="mt-3 text-[26px] leading-tight font-medium">KoreFi can’t hear you</h1>
        <p className="mt-2 text-[16px] text-[#6f6f6f]">Your microphone is off for KoreFi. Turn it on in your phone’s settings, or type instead.</p>
      </div>
      <div className={`${css.bottom} flex flex-col gap-2.5`}>
        <Button kind="orange" onClick={onRetry}>Try again</Button>
        <Button kind="glass" onClick={onType}>Type instead</Button>
      </div>
    </div>
  );
}

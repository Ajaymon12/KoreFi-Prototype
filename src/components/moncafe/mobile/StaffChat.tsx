"use client";
// One conversation in the staff phone app: KoreFi's messages with their choices underneath, and what staff send back by
// typing, voice note, photo or call. Design: Figma "Staff", rows 2 to 5.

import { useDemoLock } from "@/lib/moncafe/demoLock";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, AudioLines, Camera, Check, ChevronLeft, Image as ImageIcon, Languages, Mic, Phone, Plus, Sparkles, Trash2 } from "lucide-react";
import { asset } from "@/lib/asset";
import { chatName, typing, type ChatId, type Msg, type StaffState } from "@/lib/moncafe/staffPractice";
import { LanguagePicker, langName, ModelPicker, modelName, type ModelKind } from "./countSheets";
import { css, Notice, RoundButton, Row, Sheet } from "./phoneParts";
import { Art, type ArtName, clock, length, Picture, ShiftLine, staff, TabIcon } from "./staffParts";
import { StockCard } from "./stockParts";

const Img = ({ name, w, h }: { name: string; w: number; h: number }) => (
  // eslint-disable-next-line @next/next/no-img-element -- a tiny local icon
  <img src={asset(`/phone/${name}.svg`)} alt="" width={w} height={h} className="shrink-0" />
);

type Props = {
  state: StaffState;
  chat: ChatId;
  busy: boolean;
  problem: string;
  /** Recordings made since the app was opened, by message. */
  sounds: Record<number, string>;
  record: boolean;
  onBack: () => void;
  onCall: () => void;
  onTap: (m: Msg, choice: string) => void;
  onTask: (m: Msg, i: number) => void;
  /** Changing a number on the count's card. */
  onFix: (key: string) => void;
  onSend: Send;
};
export type Send = { text: (t: string) => void; voice: (b: Blob, seconds: number) => void; photo: (f: Blob) => void };

export function StaffChat({ state, chat, busy, record, onSend, onCall, ...rest }: Props) {
  const team = chat === "team";
  const locked = useDemoLock();
  return (
    <ChatScreen {...rest} name={chatName(state, chat)} day={locked || chat === "stock" ? "Today" : "Practice, today"} art={team ? undefined : chat === "shifts" ? "shifts-small" : "inventory-small"} msgs={state.chats[chat]} thinking={busy || typing(state, chat)} onCall={team ? undefined : onCall}>
      <Composer placeholder="Message" onSend={onSend} record={record} sample={chat === "deliveries"} models={!team} count={chat === "stock"} />
    </ChatScreen>
  );
}

/** One conversation. `art`: KoreFi's character; without, it's a group of people. `children`: where to write. */
export function ChatScreen({ name, day, art, msgs, thinking, problem, sounds, onBack, onCall, onTap, onTask = () => {}, onFix = () => {}, children }: { name: string; day: string; art?: ArtName; msgs: Msg[]; thinking: boolean; problem: string; sounds: Props["sounds"]; onBack: () => void; onCall?: () => void; onTap: Props["onTap"]; onTask?: Props["onTask"]; onFix?: Props["onFix"]; children: ReactNode }) {
  const scroll = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  useLayoutEffect(() => {
    const el = scroll.current!;
    el.scrollTop = el.scrollHeight;
  }, [msgs.length, thinking, problem]);
  const team = !art;
  return (
    <div className={`${staff.screen} ${staff.chat}`} style={{ backgroundImage: `url(${asset("/phone/chat-background.svg")})` }}>
      <header className={staff.head} data-small={small || team || undefined}>
        <RoundButton aria-label="Back to chats" onClick={onBack}>
          <ChevronLeft size={22} />
        </RoundButton>
        <div className="flex min-w-0 flex-1 flex-col items-center">
          <div className={staff.face}>{!art ? <span className="grid size-11 place-items-center rounded-full bg-[#ece6e0]"><UsersIcon /></span> : <Art name={art} size={88} className="!h-full !w-auto" />}</div>
          <h1 className="truncate leading-normal font-medium">
            {/* Reading back, the day takes the name's place. */}
            <span className={small ? "sr-only" : undefined}>{name}</span>
            {small && <span aria-hidden>Today</span>}
          </h1>
        </div>
        {!onCall ? (
          <span className="size-11" />
        ) : (
          <RoundButton aria-label="Call KoreFi" onClick={onCall}>
            <Phone size={20} strokeWidth={1.75} />
          </RoundButton>
        )}
      </header>
      <div ref={scroll} className={staff.scroll} onScroll={(e) => setSmall(e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight > 60)}>
        <div className={staff.thread} aria-live="polite">
          <p className={staff.day}>{day}</p>
          {msgs.map((m) => (
            <Message key={m.id} m={m} team={team} sound={sounds[m.id]} onTap={onTap} onTask={onTask} onFix={onFix} />
          ))}
          {thinking && (
            <div className={staff.from} role="status" aria-label="KoreFi is typing">
              <span className={staff.dots}><i /><i /><i /></span>
            </div>
          )}
          {problem && <Notice title={problem} />}
        </div>
      </div>
      <div className="px-4 pt-1.5" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }}>
        {children}
      </div>
    </div>
  );
}

const UsersIcon = () => <span className={staff.tab} style={{ flex: "none" }}><TabIcon name="users" /></span>;

function Message({ m, team, sound, onTap, onTask, onFix }: { m: Msg; team: boolean; sound?: string; onFix: Props["onFix"]; onTap: Props["onTap"]; onTask: Props["onTask"] }) {
  const you = m.who === "you";
  const time = (
    <span className={staff.time}>
      {clock(m.at)}
      {you && <Img name="icon-seen" w={18} h={12} />}
    </span>
  );
  if (m.voice != null) return <VoiceNote seconds={m.voice} sound={sound} time={time} />;
  if (m.call != null)
    return (
      <div className={`${staff.mine} flex items-center gap-3 !py-3`}>
        <span className="grid size-10 place-items-center rounded-full bg-white"><Phone size={20} strokeWidth={1.75} aria-hidden /></span>
        <span className="flex flex-col">
          <span className="text-[16px] font-medium">Voice call</span>
          <span className="text-[13px] leading-[18px] text-[#6f6f6f]">{m.call >= 60 ? `${Math.floor(m.call / 60)} min ` : ""}{m.call % 60} sec, {clock(m.at)}</span>
        </span>
      </div>
    );
  if (m.photo)
    return (
      <div className={`${staff.mine} !p-1`}>
        <div className="relative overflow-hidden rounded-[13px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a photo just taken on this phone */}
          <img src={m.photo} alt="The photo you sent" width={262} height={190} className="h-[190px] w-[262px] object-cover" />
          <span className="absolute right-1.5 bottom-1.5 rounded-[10px] bg-[#1717179e] px-2 py-[3px] text-[11px] leading-[14px] text-white">{clock(m.at)}</span>
        </div>
      </div>
    );
  return (
    <>
      {m.card && <StockCard card={m.card} onFix={m.card.shared ? undefined : onFix} />}
      <div className={you ? staff.mine : `${staff.from} ${m.rows || m.tasks ? staff.wide : ""}`}>
        {team && !you && <p className="mb-0.5 text-[13px] leading-[18px] font-medium text-[#b84a06]">{m.who === "korefi" ? "KoreFi" : m.who}</p>}
        <div className={staff.said}>
          {m.text}
          <span className={staff.gap} />
          {time}
        </div>
        {m.rows && (
          <div className={staff.rows}>
            {m.rows.map((r, i) =>
              "shift" in r ? (
                <div key={i} className="flex items-center gap-3 py-2.5">
                  <ShiftLine shift={r.shift} detail={r.detail} />
                </div>
              ) : (
                <div key={i} className="flex items-center gap-3 py-1">
                  <Picture name={r.item} />
                  <span className="flex-1 text-[16px] font-medium">{r.item}</span>
                  <span className="text-[16px]">{r.value}</span>
                </div>
              ),
            )}
          </div>
        )}
        {m.tasks && (
          <div className="mt-1.5">
            {m.tasks.map((t, i) => (
              <button key={t.text} type="button" role="checkbox" aria-checked={t.done} disabled={!!m.picked} onClick={() => onTask(m, i)} className="flex min-h-11 w-full items-center gap-3 text-left">
                <span className={staff.check}>{t.done && <Check size={15} strokeWidth={2.5} aria-hidden />}</span>
                <span className={`text-[16px] leading-[21px] ${t.done ? "text-[#6f6f6f]" : ""}`}>{t.text}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {m.choices && (
        <div className={staff.choices}>
          {m.choices.map((c) => (
            <button key={c.id} type="button" className={staff.choice} disabled={!!m.picked} onClick={() => onTap(m, c.id)}>
              <span>{c.label}</span>
              {!m.picked && <Img name="icon-send" w={20} h={20} />}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const BARS = [6, 10, 16, 8, 20, 24, 14, 8, 18, 22, 12, 6, 14, 20, 26, 16, 10, 18, 8, 12, 22, 14, 8, 16, 10, 6, 12, 18, 8, 6];
const VoiceWave = () => <span aria-hidden className={staff.wave}>{BARS.map((h, i) => <i key={i} style={{ height: h }} />)}</span>;

/** Plays back while the app is open; the sound itself isn't kept. */
function VoiceNote({ seconds, sound, time }: { seconds: number; sound?: string; time: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => () => audio.current?.pause(), []);
  const play = () => {
    if (on) return audio.current?.pause();
    const a = (audio.current ??= new Audio(sound));
    a.onpause = a.onended = () => setOn(false);
    void a.play().then(() => setOn(true), () => {});
  };
  return (
    <div className={`${staff.mine} w-[300px] !py-1.5`}>
      <div className="flex items-center gap-1">
        <button type="button" aria-label={on ? "Pause your voice note" : "Play your voice note"} disabled={!sound} onClick={play} className="-ml-2 grid size-11 shrink-0 place-items-center disabled:opacity-50">
          {on ? <span className="h-4 w-3.5 border-x-4 border-[#171717]" /> : <Img name="icon-play" w={28} h={28} />}
        </button>
        <VoiceWave />
      </div>
      <div className="flex justify-between">
        <span className={staff.time}>{length(seconds)}</span>
        {time}
      </div>
    </div>
  );
}

// ───────── Writing back ─────────

/** `record`: start a voice note straight away. `sample`: offer the practice delivery's photo. `models`: KoreFi answers here, so offer the voice and chat models. */
export function Composer({ placeholder, onSend, record = false, sample = false, models = false, count = false, simple = false, photos = true }: { placeholder: string; onSend: Send; record?: boolean; sample?: boolean; models?: boolean; /** The stock count: offer its language. */ count?: boolean; /** Typing and voice only. */ simple?: boolean; /** Leave out to take them too. */ photos?: boolean }) {
  const [text, setText] = useState("");
  const [more, setMore] = useState(false);
  const [picking, setPicking] = useState<ModelKind | "language" | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const rec = useRef<{ stop: (send: boolean) => void } | null>(null);
  const take = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const live = useRef(true);

  const start = async () => {
    setProblem("");
    setSeconds(0);
    let cancelled = false;
    rec.current = { stop: () => ((cancelled = true), setSeconds(null)) };
    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      if (!live.current) return;
      setSeconds(null);
      return setProblem("KoreFi can’t hear you. Turn on the microphone in your phone’s settings, or type.");
    }
    if (cancelled || !live.current) return mic.getTracks().forEach((t) => t.stop());
    const mr = new MediaRecorder(mic);
    const parts: Blob[] = [];
    const began = Date.now();
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= 120) rec.current?.stop(true);
    }, 250);
    mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.current = {
      stop: (send) => {
        rec.current = null;
        clearInterval(timer);
        const s = Math.round((Date.now() - began) / 1000);
        mr.onstop = () => {
          mic.getTracks().forEach((t) => t.stop());
          // Under a second is a slip of the thumb.
          if (send && s >= 1) onSend.voice(new Blob(parts, { type: mr.mimeType }), s);
        };
        mr.stop();
        if (live.current) setSeconds(null);
      },
    };
    mr.start();
  };
  useEffect(() => {
    live.current = true;
    // After the screen has settled, so a screen drawn twice doesn't record twice.
    const t = record ? setTimeout(() => void start(), 50) : undefined;
    return () => {
      live.current = false;
      clearTimeout(t);
      rec.current?.stop(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);
  const send = () => {
    if (!text.trim()) return;
    onSend.text(text.trim());
    setText("");
  };
  const file = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    setMore(false);
    if (f) onSend.photo(f);
  };
  const practice = async () => {
    setMore(false);
    const res = await fetch(asset("/phone/milk-delivery.webp")).catch(() => null);
    if (res?.ok) onSend.photo(await res.blob());
  };
  return (
    <>
      {problem && <div className="pb-2"><Notice title={problem} /></div>}
      {seconds != null ? (
        <div className={staff.composer}>
          <RoundButton aria-label="Delete the voice note" onClick={() => rec.current?.stop(false)}>
            <Trash2 size={20} strokeWidth={1.75} />
          </RoundButton>
          <div className={staff.recording} role="status">
            <span className="size-2.5 shrink-0 rounded-full bg-[#cd2b31]" />
            <span className="w-9 shrink-0">{length(seconds)}</span>
            <VoiceWave />
          </div>
          <RoundButton aria-label="Send the voice note" className={staff.black} onClick={() => rec.current?.stop(true)}>
            <ArrowUp size={22} />
          </RoundButton>
        </div>
      ) : (
        <form className={staff.composer} onSubmit={(e) => (e.preventDefault(), send())}>
          {!simple && (
            <RoundButton aria-label={!photos ? "Change the model" : models ? "Add a photo, or change the model" : "Add a photo"} onClick={() => setMore(true)}>
              <Plus size={22} strokeWidth={1.75} />
            </RoundButton>
          )}
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} autoComplete="off" enterKeyHint="send" maxLength={500} />
          {!simple && photos && (
            <RoundButton aria-label="Take a photo" onClick={() => take.current?.click()}>
              <Camera size={22} strokeWidth={1.75} />
            </RoundButton>
          )}
          {text.trim() ? (
            <button type="submit" aria-label="Send" className={`${css.round} ${staff.black}`}>
              <ArrowUp size={22} />
            </button>
          ) : (
            <RoundButton aria-label="Record a voice note" className={staff.black} onClick={() => void start()}>
              <Mic size={22} strokeWidth={1.75} />
            </RoundButton>
          )}
        </form>
      )}
      <input ref={take} type="file" accept="image/*" capture="environment" hidden onChange={file} />
      <input ref={pick} type="file" accept="image/*" hidden onChange={file} />
      {more && (
        <Sheet title={models ? "More" : "Send a photo"} onClose={() => setMore(false)}>
          <div className={css.rows}>
            {photos && <Row icon={Camera} title="Take a photo" onClick={() => take.current?.click()} />}
            {photos && <Row icon={ImageIcon} title="Choose a photo" onClick={() => pick.current?.click()} />}
            {sample && <Row icon={ImageIcon} title="Use the practice photo" detail="A milk delivery with 1 gallon missing" onClick={() => void practice()} />}
            {count && <Row icon={Languages} title="Count language" value={langName()} muted onClick={() => (setMore(false), setPicking("language"))} />}
            {models && <Row icon={AudioLines} title="Voice model" value={modelName("voice")} muted onClick={() => (setMore(false), setPicking("voice"))} />}
            {models && <Row icon={Sparkles} title="Chat model" value={modelName("chat")} muted onClick={() => (setMore(false), setPicking("chat"))} />}
          </div>
        </Sheet>
      )}
      {picking === "language" && <LanguagePicker onClose={() => setPicking(null)} />}
      {picking && picking !== "language" && <ModelPicker kind={picking} onClose={() => setPicking(null)} />}
    </>
  );
}

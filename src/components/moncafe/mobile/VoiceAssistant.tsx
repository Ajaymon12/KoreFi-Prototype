"use client";
// KoreFi mobile (/mobile): a hands-free voice assistant for Mon' Cafe. Tap the orb, ask, and KoreFi answers out
// loud, then listens again until you close it. The mic button mutes; × ends the conversation.
// The loop itself (hearing, asking /api/moncafe/assistant, speaking) is in voiceLoop.ts; this is the screen.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { VoiceLoop, type Phase } from "./voiceLoop";

type Settings = { voice: string; rate: number; captions: boolean };

const SETTINGS_KEY = "korefi.mobile.voice";
const PASSCODE_KEY = "korefi.mobile.passcode";
const DEFAULTS: Settings = { voice: "", rate: 1, captions: true };
const SUGGESTIONS = ["How did we do yesterday?", "How much was charged back last week?", "Which outlet sold most last week?"];

// Settings live in localStorage; read through useSyncExternalStore so the server render uses the defaults.
const settingsListeners = new Set<() => void>();
const subscribeSettings = (fn: () => void) => {
  settingsListeners.add(fn);
  return () => settingsListeners.delete(fn);
};
const readSettings = () => localStorage.getItem(SETTINGS_KEY) ?? "";
const writeSettings = (s: Settings) => {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  settingsListeners.forEach((fn) => fn());
};

export function VoiceAssistant() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [inSession, setInSession] = useState(false);
  const [muted, setMuted] = useState(false);
  const [caption, setCaption] = useState("");
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState(false);
  const [askPasscode, setAskPasscode] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const raw = useSyncExternalStore(subscribeSettings, readSettings, () => "");
  const settings = useMemo<Settings>(() => {
    try {
      return { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return DEFAULTS;
    }
  }, [raw]);
  const saveSettings = (s: Settings) => writeSettings(s);

  const orbRef = useRef<HTMLDivElement>(null);
  const level = useRef(0); // 0–1, drives the orb's size and glow
  const loop = useRef<VoiceLoop | null>(null);

  useEffect(() => {
    const l = new VoiceLoop({
      phase: setPhase,
      heard: setHeard,
      answer: setCaption,
      error: setError,
      passcode: () => setAskPasscode(true),
      session: setInSession,
      level: (v) => {
        level.current = Math.min(1, Math.max(level.current, v));
      },
    });
    l.passcode = localStorage.getItem(PASSCODE_KEY) ?? "";
    loop.current = l;
    return () => l.stop();
  }, []);

  useEffect(() => {
    if (loop.current) loop.current.prefs = { voice: settings.voice, rate: settings.rate };
  }, [settings]);

  // English voices for the settings sheet (some browsers load them late).
  const loadVoices = () => {
    if ("speechSynthesis" in window) setVoices(speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en")));
  };
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const onChange = () => setVoices(speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en")));
    speechSynthesis.addEventListener("voiceschanged", onChange);
    return () => speechSynthesis.removeEventListener("voiceschanged", onChange);
  }, []);

  // Orb animation: the level decays each frame; speech events bump it.
  useEffect(() => {
    let raf = 0;
    let t = 0;
    const tick = () => {
      t += 1;
      const wave = phase === "speaking" ? 0.18 + 0.12 * Math.sin(t / 6) : phase === "thinking" ? 0.08 + 0.08 * Math.sin(t / 10) : 0;
      level.current = Math.max(level.current * 0.9, wave);
      orbRef.current?.style.setProperty("--lvl", level.current.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const onOrb = () => {
    setError("");
    loop.current?.tap();
    setMuted(!!loop.current?.muted);
  };
  const toggleMute = () => {
    loop.current?.toggleMute();
    setMuted(!!loop.current?.muted);
  };
  const stopSession = () => loop.current?.stop();
  const submitPasscode = (e: FormEvent) => {
    e.preventDefault();
    const code = passcode.trim();
    if (!code || !loop.current) return;
    localStorage.setItem(PASSCODE_KEY, code);
    loop.current.passcode = code;
    setAskPasscode(false);
    setPasscode("");
    setError("");
    loop.current.tap(); // inside the tap, so the phone may speak
    setMuted(!!loop.current.muted);
  };
  const ask1 = (q: string) => {
    setError("");
    loop.current?.askText(q);
  };
  const openSheet = () => {
    loadVoices();
    setSheet(true);
  };

  const status = error
    ? ""
    : !inSession
      ? "Tap to talk to KoreFi"
      : muted && phase !== "speaking" && phase !== "thinking"
        ? "Microphone off"
        : phase === "listening"
          ? "Listening…"
          : phase === "thinking"
            ? "Thinking…"
            : phase === "speaking"
              ? "Tap to interrupt"
              : "";

  return (
    <main className="kf-voice fixed inset-0 flex flex-col overflow-hidden bg-black text-white select-none">
      <style>{CSS}</style>

      {/* Top bar */}
      <header className="flex items-center justify-between px-5" style={{ paddingTop: "max(env(safe-area-inset-top), 16px)" }}>
        <div className="flex items-center gap-2 text-[13px] text-white/55">
          <span className="size-1.5 rounded-full bg-emerald-400" />
          Mon&apos; Cafe
        </div>
        <button aria-label="Voice settings" onClick={openSheet} className="grid size-10 place-items-center rounded-full text-white/80 active:bg-white/10">
          <SlidersIcon />
        </button>
      </header>

      {/* Orb + captions */}
      <section className="flex flex-1 flex-col items-center justify-center gap-10 px-8">
        <button aria-label={inSession ? "Orb" : "Start talking"} onClick={onOrb} className="kf-orb-hit rounded-full outline-none">
          <div ref={orbRef} className="kf-orb" data-phase={phase} data-on={inSession ? "1" : "0"}>
            <span className="b b1" />
            <span className="b b2" />
            <span className="b b3" />
            <span className="b b4" />
          </div>
        </button>

        <div className="flex min-h-[132px] w-full max-w-[340px] flex-col items-center gap-3 text-center">
          {error ? (
            <p className="text-[15px] leading-snug text-rose-300">{error}</p>
          ) : (
            <>
              <p className="text-[13px] tracking-wide text-white/45">{status}</p>
              {settings.captions && heard && (phase === "listening" || phase === "thinking" || phase === "speaking") && (
                <p className="text-[15px] leading-snug text-white/55">“{heard}”</p>
              )}
              {settings.captions && caption && phase === "speaking" && <p className="kf-fade text-[19px] leading-snug text-white/90">{caption}</p>}
              {!inSession && (
                <div className="mt-2 flex flex-col items-center gap-2">
                  {SUGGESTIONS.map((q) => (
                    <button key={q} onClick={() => ask1(q)} className="rounded-full border border-white/12 px-3.5 py-1.5 text-[13px] text-white/70 active:bg-white/10">
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Bottom controls */}
      <footer className="flex items-center justify-between px-8" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 28px)" }}>
        <button
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={muted}
          onClick={toggleMute}
          className={`grid size-16 place-items-center rounded-full transition-colors ${muted ? "bg-white text-black" : "bg-white/10 text-white active:bg-white/20"}`}
        >
          {muted ? <MicOffIcon /> : <MicIcon />}
        </button>
        {inSession ? (
          <button aria-label="End conversation" onClick={stopSession} className="grid size-16 place-items-center rounded-full bg-white/10 text-white active:bg-white/20">
            <XIcon />
          </button>
        ) : (
          <Link aria-label="Close" href="/" className="grid size-16 place-items-center rounded-full bg-white/10 text-white active:bg-white/20">
            <XIcon />
          </Link>
        )}
      </footer>

      {/* Passcode (deployed site only) */}
      {askPasscode && (
        <div className="fixed inset-0 z-20 flex items-end bg-black/60">
          <form onSubmit={submitPasscode} className="kf-sheet w-full rounded-t-[28px] bg-[#161618] px-6 pt-3 text-white" style={{ paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
            <h2 className="mb-1 text-[17px] font-medium">Enter passcode</h2>
            <p className="mb-4 text-[13px] text-white/55">Ask the KoreFi team for the Mon&apos; Cafe voice passcode.</p>
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="mb-3 w-full rounded-xl bg-white/8 px-3 py-3 text-[16px] outline-none"
              placeholder="Passcode"
            />
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setAskPasscode(false)} className="rounded-xl bg-white/8 py-3 text-[15px] text-white/80">
                Cancel
              </button>
              <button type="submit" className="rounded-xl bg-[#f76808] py-3 text-[15px] font-medium text-white">
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Settings sheet */}
      {sheet && (
        <div className="fixed inset-0 z-10 flex items-end bg-black/60" onClick={() => setSheet(false)}>
          <div
            className="kf-sheet w-full rounded-t-[28px] bg-[#161618] px-6 pt-3 text-white"
            style={{ paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
            <h2 className="mb-4 text-[17px] font-medium">Voice</h2>

            <label className="mb-4 block">
              <span className="mb-1.5 block text-[13px] text-white/55">KoreFi&apos;s voice</span>
              <select
                value={settings.voice}
                onChange={(e) => saveSettings({ ...settings, voice: e.target.value })}
                className="w-full rounded-xl bg-white/8 px-3 py-3 text-[15px] outline-none"
              >
                <option value="">Default</option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="mb-4">
              <span className="mb-1.5 block text-[13px] text-white/55">Speed</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { r: 0.9, l: "Slower" },
                  { r: 1, l: "Normal" },
                  { r: 1.15, l: "Faster" },
                ].map((o) => (
                  <button key={o.r} onClick={() => saveSettings({ ...settings, rate: o.r })} className={`rounded-xl py-2.5 text-[14px] ${settings.rate === o.r ? "bg-white text-black" : "bg-white/8 text-white/80"}`}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            <button onClick={() => saveSettings({ ...settings, captions: !settings.captions })} className="mb-5 flex w-full items-center justify-between rounded-xl bg-white/8 px-3 py-3 text-[15px]">
              Show captions
              <span className={`relative h-6 w-10 rounded-full transition-colors ${settings.captions ? "bg-[#f76808]" : "bg-white/20"}`}>
                <span className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${settings.captions ? "left-[18px]" : "left-0.5"}`} />
              </span>
            </button>

            <p className="text-[13px] leading-snug text-white/45">
              Your Telegram bot keeps working alongside this app. Scheduled updates still go to Telegram; manage it in{" "}
              <Link href="/integrations" className="text-white/75 underline underline-offset-2">
                Integrations
              </Link>
              .
            </p>
          </div>
        </div>
      )}
    </main>
  );
}

// ── Icons ──
const icon = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const MicIcon = () => (
  <svg {...icon}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);
const MicOffIcon = () => (
  <svg {...icon}>
    <path d="M15 9.5V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 4.6 2.5M5 11a7 7 0 0 0 11.3 5.5M19 11a7 7 0 0 1-.5 2.5M12 18v3M3 3l18 18" />
  </svg>
);
const XIcon = () => (
  <svg {...icon} strokeWidth={2.2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const SlidersIcon = () => (
  <svg {...icon} width={22} height={22}>
    <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
    <circle cx="15" cy="8" r="2" />
    <circle cx="9" cy="16" r="2" />
  </svg>
);

// ── The orb: a KoreFi-orange sphere (foundation.css --brand-*) with drifting clouds (blurred blobs). --lvl (0–1) swells it with the voice. ──
const CSS = `
.kf-orb-hit { -webkit-tap-highlight-color: transparent; }
.kf-orb {
  --lvl: 0; --spd: 22s;
  position: relative; width: min(64vw, 280px); aspect-ratio: 1; border-radius: 50%; overflow: hidden;
  background: radial-gradient(circle at 50% 30%, #fff1e7 0%, #ffcca7 36%, #fa934e 68%, #ed5f00 100%);
  transform: scale(calc(0.94 + var(--lvl) * 0.14)); transition: transform 90ms linear, opacity 400ms;
  box-shadow: 0 0 calc(40px + var(--lvl) * 90px) rgba(247, 104, 8, calc(0.12 + var(--lvl) * 0.35));
  isolation: isolate;
}
.kf-orb[data-on="0"] { opacity: .92; }
.kf-orb[data-phase="listening"] { --spd: 12s; }
.kf-orb[data-phase="speaking"] { --spd: 9s; }
.kf-orb[data-phase="thinking"] { --spd: 4s; animation: kf-breathe 1.6s ease-in-out infinite; }
.kf-orb .b { position: absolute; border-radius: 50%; filter: blur(22px); mix-blend-mode: screen; animation: kf-drift var(--spd) linear infinite; }
.kf-orb .b1 { width: 70%; height: 55%; left: 8%; top: 18%; background: rgba(255,248,242,.95); transform-origin: 70% 60%; }
.kf-orb .b2 { width: 55%; height: 60%; left: 40%; top: 35%; background: rgba(255,220,195,.85); transform-origin: 30% 40%; animation-duration: calc(var(--spd) * 1.4); animation-direction: reverse; }
.kf-orb .b3 { width: 60%; height: 45%; left: -5%; top: 55%; background: rgba(237,95,0,.9); mix-blend-mode: normal; filter: blur(26px); transform-origin: 80% 20%; animation-duration: calc(var(--spd) * 1.1); }
.kf-orb .b4 { width: 40%; height: 40%; left: 55%; top: 5%; background: rgba(255,179,129,.9); transform-origin: 20% 80%; animation-duration: calc(var(--spd) * .8); }
@keyframes kf-drift { to { transform: rotate(360deg); } }
@keyframes kf-breathe { 50% { filter: brightness(1.12); } }
.kf-fade { animation: kf-in .35s ease-out; }
@keyframes kf-in { from { opacity: 0; transform: translateY(4px); } }
.kf-sheet { animation: kf-up .25s cubic-bezier(.2,.8,.2,1); }
@keyframes kf-up { from { transform: translateY(100%); } }
@media (prefers-reduced-motion: reduce) { .kf-orb .b, .kf-orb { animation: none !important; } }
`;

// The stock count's live voice, kept out of React. The microphone stays open for the whole call and streams to Google,
// which sends back words as they're said; KoreFi's lines are recordings (voiceBank). Backups: if live hearing fails, what's said is
// recorded and heard on the server (the paid voice model always works that way, so silence costs nothing); a line with no recording is read live by Deepgram, or else by the phone's own voice.
// (voiceLoop is the voice assistant's, which asks one question at a time.)

import type { HearingId } from "@/lib/moncafe/models";
import { spokenLines, type VoiceId } from "@/lib/moncafe/countVoices";
import { LANGS, type Lang } from "@/lib/moncafe/languages";
import { stopIn } from "@/lib/moncafe/spoken";
import { untilSent } from "./signal";
import { loadBank, playLines, type Bank } from "./voiceBank";

export type VoicePhase = "thinking" | "listening" | "speaking";
/**
 * `listing`: they're saying a whole list, so the microphone stays open and an empty answer is normal.
 * `loose`: a number is waiting for its item.
 */
export type Line = { answer: string; sig: string; end: boolean; listing?: boolean; loose?: boolean; /** They named an item: asked out loud if its number doesn't come. `said`: it's being asked. */ ask?: { answer: string; sig: string; said: () => void }; /** Spanish and Thai are read by the phone's own voice: the recordings are English. */ lang?: Lang; /** What's counted and what isn't, for the live voice to answer from. */ note?: string };
/** `own`: the live voice answers questions itself. `ask`: it couldn't, so the server does. */
export type Said = { text: string; own?: "1"; ask?: true; /** The live voice's own words, to check against the count. */ voice?: true } | { audio: Blob };
type Events = {
  phase: (p: VoicePhase) => void;
  /** Words so far, while they're being said. */
  hearing: (text: string) => void;
  /** `mic`: no microphone. `lost`: the connection, or the phone took the microphone away. `you`: they said stop. */
  stopped: (why: "mic" | "lost" | "end" | "you", message?: string) => void;
  /** Which voice read a line: the recordings, or a backup. */
  voice: (whose: "recorded" | "deepgram" | "phone") => void;
  /** What KoreFi is saying in its own words, as it says it (the live voice). Empty: back to our line. */
  saying?: (text: string) => void;
  /** True: the server couldn't answer, so they have to say it again. False: the next answer came. */
  missed?: (on: boolean) => void;
  /** False: no signal, so what's said waits on the phone. */
  signal?: (on: boolean) => void;
  /** Seconds from the end of what was said to KoreFi's voice. */
  waited: (seconds: number) => void;
};

const RATE = 16_000;
const VOICE_RATE = 24_000;
const LOUD = 0.02;
const VOICE_URL = "/api/moncafe/count-call/voice";
/** Away longer than this (locked, or another app), and the call is over. */
export const AWAY = 10 * 60_000;
/** This many answers in a row that don't come, and the call ends. */
const MOST_MISSED = 3;
/** Quiet for this long after an item's name, and KoreFi asks how many. In a loud kitchen, this long without a word. */
const ASK_AFTER = 2500;
const ASK_AT_LAST = 6000;
const MISSED = "Sorry, I didn't catch that.";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// 40 ms at a time, as 16-bit sound at 16,000 samples a second, whatever the phone records at.
const WORKLET = `
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(640); this.n = 0; this.pos = 0; this.sum = 0; this.count = 0; this.power = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (!ch) return true;
    const step = sampleRate / ${RATE};
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i]; this.count++; this.pos++;
      if (this.pos < step) continue;
      this.pos -= step;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0; this.count = 0; this.power += v * v;
      this.out[this.n++] = v * 32767;
      if (this.n === 640) {
        this.port.postMessage({ pcm: this.out.slice(), rms: Math.sqrt(this.power / 640) });
        this.n = 0; this.power = 0;
      }
    }
    return true;
  }
}
registerProcessor("mic", Mic);`;

const base64 = (pcm: Int16Array) => btoa(String.fromCharCode(...new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)));

function wav(frames: Int16Array[]): Blob {
  const bytes = frames.reduce((n, f) => n + f.byteLength, 0);
  const h = new DataView(new ArrayBuffer(44));
  const word = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  h.setUint32(4, 36 + bytes, true);
  word(8, "WAVEfmt ");
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 1, true);
  h.setUint32(24, RATE, true);
  h.setUint32(28, RATE * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  word(36, "data");
  h.setUint32(40, bytes, true);
  return new Blob([h, ...(frames as Int16Array<ArrayBuffer>[])], { type: "audio/wav" });
}

export class CountVoice {
  private on = false;
  private phase: VoicePhase = "thinking";
  private muted = false;
  /** Only the newest turn may speak or listen: a tap can start one while another is still going. */
  private turns = 0;
  /** Answers in a row that didn't come. */
  private misses = 0;
  private ctx: AudioContext | null = null;
  private mic: MediaStream | null = null;
  private lock: { release: () => Promise<void> } | null = null;
  private ws: WebSocket | null = null;
  /** Google is listening. While it isn't (connecting), what's said waits in `queue`. */
  private live = false;
  private tries = 0;
  /** Live hearing didn't work: record and send instead. */
  private recording = false;
  private queue: Int16Array[] = [];
  private spoke = false;
  private quiet = 0;
  private lastLoud = 0;
  /** Words heard so far without Google saying they're finished. */
  private words = "";
  private unfinished: ReturnType<typeof setTimeout> | undefined;
  /** Deepgram's voice failed once, so the phone reads the rest. */
  private phoneReads = false;
  private hush: (() => void) | null = null;
  /** Requests go one at a time: each carries the count that the last one sent back. */
  private chain: Promise<unknown> = Promise.resolve();
  /** The newest answer. While it's `listing`, what's heard is sent without closing the microphone. */
  private line: Line | null = null;
  private sending = 0;
  /** Something to say once they pause. */
  private toSay: Line | null = null;
  private node: AudioWorkletNode | null = null;
  private offline = false;
  /** The last ten seconds, in case the signal went while they were saying it. */
  private recent: { pcm: Int16Array; loud: boolean }[] = [];
  private away = 0;
  private bank: Promise<Bank | null> = Promise.resolve(null);

  constructor(
    private events: Events,
    private post: (said: Said) => Promise<Line>,
    private who: VoiceId,
    private model: HearingId = "free",
    private lang: Lang = "en",
  ) {}

  /** From a tap (phones only let a page speak or listen after one). `first`: KoreFi's opening line. */
  async start(first: () => Promise<Line>) {
    this.on = true;
    // Both have to start inside the tap.
    const ctx = (this.ctx = new AudioContext());
    void ctx.resume();
    this.bank = loadBank(ctx, this.who).catch(() => null);
    if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
    if (!(await this.openMic())) return this.finish("mic");
    if (!this.on) return this.close();
    document.addEventListener("visibilitychange", this.hidden);
    window.addEventListener?.("offline", this.lostSignal);
    window.addEventListener?.("online", this.gotSignal);
    this.stayAwake();
    if (this.model === "free") void this.connect();
    else this.recording = true;
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      if (!this.on) return;
      const node = (this.node = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 }));
      node.port.onmessage = (e: MessageEvent<{ pcm: Int16Array; rms: number }>) => this.frame(e.data.pcm, e.data.rms);
      ctx.createMediaStreamSource(this.mic!).connect(node);
    } catch {
      return this.finish("mic");
    }
    await this.turn(first);
  }

  /** Something typed or tapped during the call, or a number set on the screen. */
  say(text: string) {
    return this.turn(() => this.post({ text }));
  }
  async turn(ask: () => Promise<Line>) {
    const mine = ++this.turns;
    this.hush?.();
    this.toSay = null;
    this.enter("thinking");
    this.reset();
    const voiced = this.lastLoud;
    try {
      const line = await this.inOrder(ask);
      if (!this.on || mine !== this.turns) return;
      this.line = line;
      this.answered();
      if (line.answer) {
        this.enter("speaking");
        await this.speak(line, () => voiced && this.events.waited((performance.now() - voiced) / 1000));
        // Let the end of KoreFi's own voice fade before listening.
        await wait(150);
      }
      if (!this.on || mine !== this.turns) return;
      if (line.end) return this.finish("end");
      this.listen();
    } catch (e) {
      if (this.on && mine === this.turns) await this.miss(e, mine);
    }
  }
  private answered() {
    if (this.misses) this.events.missed?.(false);
    this.misses = 0;
  }
  /** One answer that doesn't come isn't worth losing the call: KoreFi says so, and listens again. */
  private async miss(e: unknown, mine: number) {
    // Nothing to carry on from if the call never started.
    if (!this.line || ++this.misses >= MOST_MISSED) return this.finish("lost", e instanceof Error ? e.message : undefined);
    this.events.missed?.(true);
    this.enter("speaking");
    await this.speak({ answer: MISSED, sig: "", end: false }, () => {}).catch(() => {});
    if (this.on && mine === this.turns) this.listen();
  }

  /** Stop KoreFi mid-sentence and answer. */
  interrupt() {
    this.hush?.();
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.reset();
  }
  stop() {
    this.on = false;
    this.close();
  }

  // ── Internals ──

  private async openMic() {
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      return false;
    }
    // A phone call or another app took the microphone. While the phone is locked, that's expected: see `hidden`.
    this.mic.getAudioTracks()[0].onended = () => !document.hidden && !this.away && this.finish("lost");
    return true;
  }
  /** The screen stays on during a call. The phone lets go of this whenever the page is hidden. */
  private stayAwake() {
    void navigator.wakeLock?.request("screen").then(
      (l) => {
        if (this.on) this.lock = l;
        else void l.release();
      },
      () => {},
    );
  }
  /** Phones cut the microphone when the screen locks or another app opens. The call waits, and carries on when they're back. */
  private hidden = () => {
    if (document.hidden) {
      this.away = performance.now();
      this.hush?.();
      const said = this.words;
      this.reset();
      this.recent = [];
      if (said) void this.more({ text: said });
      const { ws } = this;
      this.ws = null;
      this.live = false;
      ws?.close();
    } else if (this.away) void this.back();
  };
  private async back() {
    const long = performance.now() - this.away > AWAY;
    if (long) return this.finish("lost");
    void this.ctx?.resume();
    if (this.mic?.getAudioTracks()[0]?.readyState === "ended") {
      if (!(await this.openMic())) return this.finish("mic");
      if (this.on && this.node && this.ctx) this.ctx.createMediaStreamSource(this.mic!).connect(this.node);
    }
    this.away = 0;
    if (!this.on) return this.close();
    this.stayAwake();
    this.tries = 0;
    if (this.model === "free" && !this.offline) {
      this.recording = false;
      void this.connect();
    }
    if (this.phase === "listening") this.listen();
  }
  /** No signal: what they say is recorded on the phone, and sent when there's signal again. */
  private lostSignal = () => {
    if (!this.on) return;
    // A tap waits for the signal, but they can keep talking.
    if (this.offline) return this.phase === "thinking" ? this.enter("listening") : undefined;
    this.offline = this.recording = true;
    const { ws } = this;
    this.ws = null;
    this.live = false;
    ws?.close();
    clearTimeout(this.unfinished);
    this.words = "";
    this.queue = this.recent.map((f) => f.pcm);
    this.spoke = this.recent.some((f) => f.loud);
    this.recent = [];
    this.quiet = 0;
    this.events.signal?.(false);
    if (this.phase === "thinking") this.enter("listening");
  };
  private gotSignal = () => {
    if (!this.offline || !this.on) return;
    this.offline = false;
    this.tries = 0;
    this.events.signal?.(true);
    if (this.model !== "free") return;
    this.recording = false;
    void this.connect();
  };
  private finish(why: "mic" | "lost" | "end" | "you", message?: string) {
    if (!this.on) return;
    this.stop();
    this.events.stopped(why, message);
  }
  private close() {
    this.hush?.();
    clearTimeout(this.unfinished);
    document.removeEventListener("visibilitychange", this.hidden);
    window.removeEventListener?.("offline", this.lostSignal);
    window.removeEventListener?.("online", this.gotSignal);
    this.ws?.close();
    this.ws = null;
    this.mic?.getTracks().forEach((t) => t.stop());
    void this.lock?.release().catch(() => {});
    if (this.ctx?.state !== "closed") void this.ctx?.close();
  }
  private enter(p: VoicePhase) {
    this.phase = p;
    this.events.phase(p);
  }
  private reset() {
    clearTimeout(this.unfinished);
    this.words = "";
    this.queue = [];
    this.spoke = false;
    this.quiet = 0;
  }
  private listen() {
    this.reset();
    this.lastLoud = 0;
    this.enter("listening");
    void this.askNumber();
  }
  /** "Vegetable oil", and then nothing: ask how many, once. */
  private async askNumber() {
    const { line } = this;
    if (!line?.ask) return;
    const since = performance.now();
    const quiet = () => {
      const now = performance.now();
      return this.phase === "listening" && !this.muted && !this.words && !this.sending && now - since > ASK_AFTER && (now - this.lastLoud > ASK_AFTER || now - since > ASK_AT_LAST);
    };
    while (this.on && this.line === line && !quiet()) await wait(100);
    if (!this.on || this.line !== line) return;
    const { said, ...ask } = line.ask;
    said();
    await this.turn(async () => ({ ...line, ...ask, ask: undefined }));
  }

  private inOrder(ask: () => Promise<Line>): Promise<Line> {
    // What they said is still sent if they hang up before there's signal.
    const p = this.chain.then(() => untilSent(ask, this.lostSignal, this.gotSignal));
    this.chain = p.catch(() => {});
    return p;
  }
  /** Part of a list: sent while they carry on talking. */
  private async more(said: Said) {
    const mine = this.turns;
    this.sending++;
    try {
      const line = await this.inOrder(() => this.post(said));
      if (!this.on || mine !== this.turns) return;
      this.line = line;
      this.answered();
      if (line.answer) this.toSay = line;
      // They said which item it was before KoreFi could ask.
      else if (this.toSay?.loose && !line.loose) this.toSay = null;
    } catch (e) {
      if (this.on && mine === this.turns) await this.miss(e, mine);
      return;
    } finally {
      this.sending--;
    }
    if (!this.toSay) return void this.askNumber();
    // Not over their next words. A loud kitchen can't hold it up for more than three seconds.
    const since = performance.now();
    while (this.on && mine === this.turns && (this.sending || this.words || (performance.now() - this.lastLoud < 450 && performance.now() - since < 3000))) await wait(50);
    const say = this.toSay;
    if (this.on && mine === this.turns && say) void this.turn(async () => say);
  }

  private async connect() {
    this.live = false;
    try {
      const res = await fetch(VOICE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hear: true, lang: this.lang }), signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error();
      const { url, setup } = (await res.json()) as { url: string; setup: object };
      if (!this.on) return;
      const ws = (this.ws = new WebSocket(url));
      const slow = setTimeout(() => ws.close(), 6000);
      ws.onopen = () => ws.send(JSON.stringify({ setup }));
      ws.onmessage = async (e: MessageEvent<string | Blob>) => {
        const m = JSON.parse(typeof e.data === "string" ? e.data : await e.data.text()) as { setupComplete?: object; serverContent?: { interimInputTranscription?: { text?: string }; inputTranscription?: { text?: string } } };
        if (this.ws !== ws) return;
        if (m.setupComplete) {
          clearTimeout(slow);
          this.live = true;
          this.queue.forEach((f) => this.send(f));
          this.queue = [];
        }
        const done = m.serverContent?.inputTranscription?.text?.trim();
        const soFar = m.serverContent?.interimInputTranscription?.text?.trim();
        if (this.phase !== "listening" || this.muted) return;
        if (done) return this.heard(done);
        if (!soFar) return;
        this.words = soFar;
        this.events.hearing(soFar);
        // Google sometimes never says it's finished. This long without a new word is; sooner in a list, where a name waits for its number anyway.
        clearTimeout(this.unfinished);
        this.unfinished = setTimeout(() => this.phase === "listening" && this.words && this.heard(this.words), this.line?.listing ? 1300 : 2500);
      };
      ws.onclose = () => {
        clearTimeout(slow);
        if (this.ws === ws && this.on) this.dropped();
      };
    } catch {
      if (this.on) this.dropped();
    }
  }
  /** The hearing connection closed (it lasts 15 minutes at most): open another, twice. After that, record. */
  private dropped() {
    this.live = false;
    this.ws = null;
    if (this.tries++ < 2) void wait(300).then(() => (this.on ? this.connect() : undefined));
    else this.recording = true;
  }
  private heard(text: string) {
    this.events.hearing(text);
    this.recent = [];
    const stop = stopIn(text, this.line?.lang ?? this.lang);
    if (stop) {
      this.toSay = null;
      this.hush?.();
      if (stop.is === "hush") return this.listen();
      return void this.leave(stop.before);
    }
    if (this.line?.listing) {
      clearTimeout(this.unfinished);
      this.words = "";
      return void this.more({ text });
    }
    void this.turn(() => this.post({ text }));
  }

  /** They said stop: straight away, with no goodbye. What they said before it is still written down. */
  private async leave(before: string) {
    this.turns++;
    this.enter("thinking");
    const sent = before ? this.inOrder(() => this.post({ text: before })) : this.chain;
    await Promise.race([sent.catch(() => {}), wait(2500)]);
    this.finish("you");
  }

  private send(pcm: Int16Array) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ realtimeInput: { audio: { data: base64(pcm), mimeType: `audio/pcm;rate=${RATE}` } } }));
  }
  private frame(pcm: Int16Array, rms: number) {
    const open = this.phase === "listening" && !this.muted;
    if (open && rms > LOUD) this.lastLoud = performance.now();
    // Silence while KoreFi speaks, so it doesn't hear itself and the connection stays open.
    if (this.live) {
      if (open && this.recent.push({ pcm, loud: rms > LOUD }) > 250) this.recent.shift();
      // The words aren't leaving the phone: three seconds of sound are waiting.
      if ((this.ws?.bufferedAmount ?? 0) > 130_000) return this.lostSignal();
      return this.send(open ? pcm : new Int16Array(pcm.length));
    }
    if (!open) return;
    this.queue.push(pcm);
    if (!this.recording) {
      if (this.queue.length > 250) this.queue.shift(); // 10 seconds
      return;
    }
    if (rms > LOUD) {
      this.spoke = true;
      this.quiet = 0;
    } else if (this.spoke) this.quiet++;
    else if (this.queue.length > 12) this.queue.shift(); // keep half a second from before they speak
    if (this.spoke && (this.quiet > 25 || this.queue.length > 500)) {
      const audio = wav(this.queue);
      if (this.line?.listing || this.offline) {
        this.queue = [];
        this.spoke = false;
        this.quiet = 0;
        return void this.more({ audio });
      }
      void this.turn(() => this.post({ audio }));
    }
  }

  private async speak({ answer, sig, lang = "en" }: Line, started: () => void) {
    const ctx = this.ctx!;
    const playing = new Set<AudioBufferSourceNode>();
    const abort = new AbortController();
    let stopped = false;
    let at = 0;
    let mine: (() => void) | null = null;
    const cut = new Promise<void>((resolve) => {
      mine = this.hush = () => {
        stopped = true;
        abort.abort();
        playing.forEach((s) => s.stop());
        if ("speechSynthesis" in window) speechSynthesis.cancel();
        resolve();
      };
    });
    const play = (bytes: Uint8Array) => {
      const pcm = new Int16Array(bytes.slice(0, bytes.length & ~1).buffer);
      const buf = ctx.createBuffer(1, pcm.length, VOICE_RATE);
      buf.getChannelData(0).set(Float32Array.from(pcm, (v) => v / 32768));
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(ctx.destination);
      // A little slack before the first piece, and again if the sound ran out.
      if (at < ctx.currentTime) {
        if (!at) started();
        at = ctx.currentTime + 0.08;
      }
      s.start(at);
      at += buf.duration;
      playing.add(s);
      s.onended = () => playing.delete(s);
    };
    const recorded = async () => {
      const bank = await Promise.race([this.bank, wait(4000).then(() => null)]);
      // A name or an outlet nobody recorded is on the screen; the rest is still in the same voice.
      const lines = spokenLines(answer).filter((l) => bank?.where[l] || !/^(?:Hi |Thanks, |Welcome back, |Let's count )/.test(l));
      if (stopped || !bank || !lines.length || !lines.every((l) => bank.where[l])) return false;
      started();
      this.events.voice("recorded");
      const { sounds, seconds } = playLines(ctx, bank, lines);
      sounds.forEach((s) => playing.add(s));
      await wait(seconds * 1000);
      return true;
    };
    const deepgram = async () => {
      if (!sig) return; // Not the server's line: the phone reads it.
      const slow = setTimeout(() => at || abort.abort(), 4000);
      try {
        const res = await fetch(VOICE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ say: answer, sig }), signal: abort.signal });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        let kept = new Uint8Array(0);
        for (;;) {
          const { done, value } = await reader.read();
          if (stopped) return;
          if (value) {
            const all = new Uint8Array(kept.length + value.length);
            all.set(kept);
            all.set(value, kept.length);
            kept = all;
          }
          // A tenth of a second at least, and whole samples.
          if (kept.length >= 4800 || (done && kept.length > 1)) {
            const whole = kept.length & ~1;
            play(kept.slice(0, whole));
            kept = kept.slice(whole);
          }
          if (done) break;
        }
        await wait(Math.max(0, at - ctx.currentTime) * 1000);
      } catch {
        // Cut off part-way: what was said is still on the screen.
        if (at && !stopped) await wait(Math.max(0, at - ctx.currentTime) * 1000);
      } finally {
        clearTimeout(slow);
      }
    };
    if (lang !== "en") {
      this.events.voice("phone");
      started();
      await Promise.race([this.phoneVoice(answer, lang), cut]);
      if (this.hush === mine) this.hush = null;
      return;
    }
    if ((await Promise.race([recorded(), cut])) || stopped) {
      if (this.hush === mine) this.hush = null;
      return;
    }
    if (!this.phoneReads) await Promise.race([deepgram(), cut]);
    if (at) this.events.voice("deepgram");
    else if (!stopped) {
      this.phoneReads = true;
      this.events.voice("phone");
      started();
      await Promise.race([this.phoneVoice(answer), cut]);
    }
    if (this.hush === mine) this.hush = null;
  }
  private phoneVoice(text: string, lang: Lang = "en") {
    if (!("speechSynthesis" in window)) return Promise.resolve();
    const said = new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANGS.find((l) => l.id === lang)!.speech;
      const all = speechSynthesis.getVoices();
      const voices = all.filter((v) => v.lang.startsWith(lang));
      // An English voice can't read Thai. The line is on the screen.
      if (lang !== "en" && all.length && !voices.length) return resolve();
      u.voice = [/premium|enhanced|natural/i, /google us|samantha/i].map((re) => voices.find((v) => re.test(v.name))).find(Boolean) ?? (lang === "en" ? null : (voices[0] ?? null));
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
    // Some phones never say they've finished.
    return Promise.race([said, wait(2000 + text.length * 90)]);
  }
}

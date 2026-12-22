// A call on OpenAI's live voice (gpt-live-1.2), with the same controls as countVoice. OpenAI hears, speaks and answers questions
// about the items by itself, straight away. Every word heard also goes to `post`, which writes the counts down; a line comes back only when a number needs it. If the call can't start, `backup` (the free voice) takes it.
// It costs by the minute, so it hangs up when nobody has spoken for a while.

import { splitQuestions, stopIn } from "@/lib/moncafe/spoken";
import { AWAY, type CountVoice, type Line, type Said, type VoicePhase } from "./countVoice";
import { untilSent } from "./signal";

type Events = ConstructorParameters<typeof CountVoice>[0];
type FromOpenAI = { type: string; delta?: string; delegation?: { id: string } };


const LIVE_URL = "/api/moncafe/count-call/live";
/** OpenAI doesn't say when a sentence is over: this long without a new word is. Cutting one in two is fine: a name waits for its number. */
const PAUSE = 900;
/** KoreFi has finished a sentence of its own: this long without a new word. */
const SAID = 1200;
const QUIET_CALL = 2 * 60_000;
const LONGEST_CALL = 10 * 60_000;
const LOUD = 0.01;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class LiveVoice {
  private on = false;
  private backup: CountVoice | null = null;
  private phase: VoicePhase = "thinking";
  private muted = false;
  private mic: MediaStream | null = null;
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private ctx: AudioContext | null = null;
  private player: HTMLAudioElement | null = null;
  private meter: ReturnType<typeof setInterval> | undefined;
  private lock: { release: () => Promise<void> } | null = null;
  private words = "";
  private pause: ReturnType<typeof setTimeout> | undefined;
  /** When someone last spoke, them or KoreFi. */
  private lastSound = 0;
  private began = 0;
  /** When this paid connection opened. A call can have more than one: see `hidden`. */
  private opened = 0;
  /** KoreFi's voice can be heard now. */
  private talking = false;
  private lastLoud = 0;
  /** A line was sent to be said, and hasn't been heard yet. */
  private due = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private sending = 0;
  private toSay: Line | null = null;
  /** KoreFi is saying a line of ours, which is on the screen already. */
  private ours = false;
  private caption = "";
  private lastCaption = 0;
  private settled: ReturnType<typeof setTimeout> | undefined;
  private note = "";
  /** Where the call is, to carry on from after a break. */
  private last: Line = { answer: "", sig: "", end: false, listing: true };
  private away = 0;
  /** The last thing they said, if OpenAI hands it over instead of answering. */
  private latest = "";

  constructor(
    private events: Events,
    private post: (said: Said) => Promise<Line>,
    private free: () => CountVoice,
    private outlet = "",
  ) {}

  /** From a tap (phones only let a page speak or listen after one). */
  async start(first: () => Promise<Line>) {
    this.on = true;
    this.events.phase("thinking");
    const ctx = (this.ctx = new AudioContext());
    void ctx.resume();
    this.player = new Audio();
    this.player.autoplay = true;
    // The list is on the screen while the call connects.
    const opening = first();
    opening.catch(() => {});
    first = () => opening;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      return this.finish("mic");
    }
    if (!this.on) return this.close();
    try {
      await this.connect();
    } catch {
      if (!this.on) return;
      // Not set up, over today's limit, or no answer: the free voice takes the call.
      this.close();
      this.backup = this.free();
      if (this.muted) this.backup.setMuted(true);
      return this.backup.start(first);
    }
    if (!this.on) return;
    this.lastSound = performance.now();
    this.opened = this.lastSound;
    this.began ||= this.lastSound; // The ten minutes are for the whole call.
    document.addEventListener("visibilitychange", this.hidden);
    window.addEventListener?.("offline", this.lostSignal);
    this.mic.getAudioTracks()[0].onended = () => !document.hidden && !this.away && this.finish("lost");
    void navigator.wakeLock?.request("screen").then(
      (l) => {
        if (this.on) this.lock = l;
        else void l.release();
      },
      () => {},
    );
    this.turn(first);
  }
  say(text: string) {
    if (this.backup) return this.backup.say(text);
    this.words = "";
    this.turn(() => this.post({ text, own: "1" }));
  }
  turn(ask: () => Promise<Line>) {
    if (this.backup) return void this.backup.turn(ask);
    this.enter("thinking");
    void this.answer(ask);
  }
  /** Stop KoreFi mid-sentence. */
  interrupt() {
    if (this.backup) return this.backup.interrupt();
    if (this.player) this.player.muted = true; // Until it's quiet: see `listenIn`.
    this.send({ type: "session.instructions.append", delegation_id: null, content: "Stop speaking now. Stay completely silent until they ask you something." });
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.backup) return this.backup.setMuted(m);
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !m));
  }
  stop() {
    this.on = false;
    if (this.backup) return this.backup.stop();
    this.close();
    this.toSay = null;
  }

  // ── Internals ──

  /** The phone is locked or another app is open: nobody can be heard, so the paid connection closes until they're back. */
  private hidden = () => {
    if (document.hidden && !this.away) {
      this.away = performance.now();
      this.sendWords();
      this.close();
      document.addEventListener("visibilitychange", this.hidden);
    } else if (!document.hidden && this.away) {
      document.removeEventListener("visibilitychange", this.hidden);
      const long = performance.now() - this.away > AWAY;
      this.away = 0;
      if (long) return this.finish("lost");
      this.phase = "thinking";
      void this.start(async () => this.resumed());
    }
  };
  private resumed = (): Line => ({ ...this.last, answer: "", sig: "", end: false });
  /** The signal went, or OpenAI closed the call: the free voice carries on, and keeps what's said until there's signal. */
  private lostSignal = () => {
    if (!this.on || this.backup || this.away || !this.began) return;
    this.sendWords();
    this.close();
    this.backup = this.free();
    if (this.muted) this.backup.setMuted(true);
    void this.backup.start(async () => this.resumed());
  };
  /** Words that hadn't been sent when the call broke off. */
  private sendWords() {
    const text = this.words.trim();
    this.words = "";
    if (text) void this.answer(() => this.post({ text, own: "1" }));
  }
  private finish(why: "mic" | "lost" | "end" | "you", message?: string) {
    if (!this.on) return;
    this.stop();
    this.events.stopped(why, message);
  }
  private close() {
    // For the cost in the API monitor. A beacon still goes out when the page is closing.
    if (this.opened) navigator.sendBeacon?.(LIVE_URL, new Blob([JSON.stringify({ ended: Math.round((performance.now() - this.opened) / 1000) })], { type: "application/json" }));
    this.opened = 0;
    clearTimeout(this.pause);
    clearTimeout(this.settled);
    clearInterval(this.meter);
    document.removeEventListener("visibilitychange", this.hidden);
    window.removeEventListener?.("offline", this.lostSignal);
    this.mic?.getTracks().forEach((t) => t.stop());
    this.player?.pause();
    void this.lock?.release().catch(() => {});
    if (this.ctx && this.ctx.state !== "closed") void this.ctx.close();
    const { pc, channel } = this;
    this.pc = this.channel = null;
    if (!pc) return;
    // Closing the session is what stops the bill; dropping the connection straight after is the second way.
    if (channel?.readyState === "open") {
      channel.onmessage = (e: MessageEvent<string>) => e.data.includes('"session.closed"') && pc.close();
      channel.send(JSON.stringify({ type: "session.close" }));
      setTimeout(() => pc.close(), 1500);
    } else pc.close();
  }
  private enter(p: VoicePhase) {
    if (p === this.phase) return;
    this.phase = p;
    this.events.phase(p);
  }
  private send(event: object) {
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(event));
  }

  private async connect() {
    const pc = (this.pc = new RTCPeerConnection());
    const channel = (this.channel = pc.createDataChannel("oai-events"));
    this.mic!.getTracks().forEach((t) => pc.addTrack(t, this.mic!));
    pc.ontrack = (e) => this.listenIn(e.streams[0] ?? new MediaStream([e.track]));
    const lost = new Promise<never>((_, no) => {
      const gone = () => (no(new Error("lost")), this.pc === pc && this.lostSignal());
      channel.onclose = gone;
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") gone();
        // Often back by itself in a moment.
        else if (pc.connectionState === "disconnected") setTimeout(() => pc.connectionState === "disconnected" && gone(), 3000);
      };
      setTimeout(() => no(new Error("slow")), 15_000);
    });
    lost.catch(() => {});
    const started = new Promise<void>((yes) => {
      channel.onmessage = (e: MessageEvent<string>) => {
        const m = JSON.parse(e.data) as FromOpenAI;
        if (m.type === "session.started") yes();
        else this.heard(m);
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    // The offer goes in one piece, so wait for the phone's addresses (two seconds is plenty).
    if (pc.iceGatheringState !== "complete") await Promise.race([new Promise<void>((r) => (pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && r())), wait(2000)]);
    if (!this.on) throw new Error("hung up");
    const res = await fetch(LIVE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sdp: pc.localDescription!.sdp, outlet: this.outlet }), signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error("not available");
    const { sdp } = (await res.json()) as { sdp: string };
    // Hung up meanwhile: closing the connection ends the session at OpenAI.
    if (!this.on) throw new Error("hung up");
    await pc.setRemoteDescription({ type: "answer", sdp });
    await Promise.race([started, lost]);
  }

  /** Plays KoreFi's voice, and measures it: OpenAI doesn't say when it starts or stops talking. */
  private listenIn(stream: MediaStream) {
    const { ctx, player } = this;
    if (!ctx || !player || !this.on) return;
    player.srcObject = stream;
    void player.play().catch(() => {});
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(a);
    const wave = new Float32Array(a.fftSize);
    clearInterval(this.meter);
    this.meter = setInterval(() => {
      a.getFloatTimeDomainData(wave);
      this.level(Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length));
    }, 100);
  }
  private level(rms: number) {
    const now = performance.now();
    if (rms > LOUD) {
      this.lastLoud = this.lastSound = now;
      this.talking = true;
      this.due = 0;
      if (!this.player?.muted) this.enter("speaking");
    } else if (this.talking && now - this.lastLoud > 700) {
      this.talking = this.ours = false;
      if (this.player) this.player.muted = false;
    }
    // Four seconds and nothing said: the line is on the screen, so carry on.
    if (this.due && now - this.due > 4000) {
      this.due = 0;
      this.ours = false;
    }
    if (!this.talking && !this.due && !this.sending && !this.toSay) this.enter("listening");
    if (!this.began) return;
    if (now - this.began > LONGEST_CALL) this.finish("lost", "Calls on OpenAI Live stop after 10 minutes. What you said is saved.");
    else if (now - this.lastSound > QUIET_CALL) this.finish("lost", "It was quiet for 2 minutes. What you said is saved.");
  }

  private heard(m: FromOpenAI) {
    if (m.type === "session.delegation.created" && m.delegation) return void this.handedOver(m.delegation.id);
    if (m.type === "session.output_transcript.delta" && m.delta) return this.captioned(m.delta);
    if (m.type === "session.closed") return this.lostSignal();
    if (m.type !== "session.input_transcript.delta" || !m.delta || this.muted) return;
    this.words += m.delta;
    this.lastSound = performance.now();
    this.events.hearing(this.words.trim());
    // OpenAI has no way to be told "stop now", so the phone goes quiet by itself, before they've finished the sentence.
    if (this.talking && stopIn(this.words, this.last.lang) && this.player) this.player.muted = true;
    clearTimeout(this.pause);
    this.pause = setTimeout(() => {
      const text = this.words.trim();
      this.words = "";
      if (!text) return;
      const stop = stopIn(text, this.last.lang);
      if (stop) {
        this.toSay = null;
        if (stop.is === "end") return void this.leave(stop.before);
        return this.interrupt();
      }
      this.latest = text;
      void this.answer(() => this.post({ text, own: "1" }));
    }, PAUSE);
  }
  /** KoreFi's own answers, written out as they're said. */
  private captioned(delta: string) {
    if (this.ours) return;
    const now = performance.now();
    this.caption = now - this.lastCaption > 1500 ? delta : this.caption + delta;
    this.lastCaption = now;
    this.events.saying?.(this.caption.trim());
    clearTimeout(this.settled);
    this.settled = setTimeout(this.agree, SAID);
  }
  /** What KoreFi said in its own words is checked against the count, so the screen never says something else. */
  private agree = () => {
    if (!this.on || this.backup || this.away) return;
    // Their words first: those are what it was about.
    if (this.words) return void (this.settled = setTimeout(this.agree, 500));
    const text = this.caption.trim();
    this.caption = "";
    if (/\d|[a-z]{3}/i.test(text)) void this.answer(() => this.post({ text, voice: true }));
  };
  /** They said stop: quiet at once, and the call ends without a goodbye. What they said before it is still written down. */
  private async leave(before: string) {
    if (this.player) this.player.muted = true;
    clearTimeout(this.settled);
    this.enter("thinking");
    if (before) void this.answer(() => this.post({ text: before, own: "1" }));
    await Promise.race([this.chain, wait(2500)]);
    this.finish("you");
  }
  /** OpenAI wants help with something. It's told quietly, so it doesn't say it's checking, and if that was a question it gets the answer to say. */
  private async handedOver(id: string) {
    this.send({ type: "session.thinking.append", delegation_id: id, content: "" });
    const asked = (this.words || this.latest).trim();
    if (!asked || !splitQuestions(asked).asked) return;
    try {
      const { answer } = await this.post({ text: asked, ask: true });
      if (this.on && answer) this.send({ type: "session.commentary.append", delegation_id: id, content: answer });
    } catch {
      // The call carries on; they can ask again.
    }
  }

  private async answer(ask: () => Promise<Line>) {
    this.sending++;
    try {
      // One at a time: each request carries the count the last one sent back.
      const p = this.chain.then(() => untilSent(ask, this.lostSignal, () => {}));
      this.chain = p.catch(() => {});
      const line = await p;
      this.last = line;
      // The free voice has the call now, and this went ahead without it.
      if (this.backup || this.away) return;
      if (this.on && line.note && line.note !== this.note) this.send({ type: "session.thinking.append", delegation_id: null, content: (this.note = line.note) });
      if (line.answer || line.end) this.toSay = line;
      // They said which item it was before KoreFi could ask.
      else if (this.toSay?.loose && !line.loose) this.toSay = null;
    } catch (e) {
      if (this.backup) return;
      return this.finish("lost", e instanceof Error ? e.message : undefined);
    } finally {
      this.sending--;
    }
    // Not over their next words.
    for (let i = 0; this.on && i < 60 && (this.sending || this.words); i++) await wait(50);
    const line = this.toSay;
    if (!this.on || !line) return;
    this.toSay = null;
    if (line.answer) {
      if (this.player) this.player.muted = false;
      this.due = performance.now();
      this.ours = true;
      this.events.saying?.("");
      this.send({ type: "session.commentary.append", delegation_id: null, content: line.answer });
    }
    if (!line.end) return;
    // Let the goodbye finish.
    for (let i = 0; this.on && i < 80 && (this.due || this.talking); i++) await wait(100);
    this.finish("end");
  }
}

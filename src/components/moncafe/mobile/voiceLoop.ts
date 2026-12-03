// The mobile assistant's conversation loop, kept out of React: listen → ask → speak → listen, until stopped.
// Hearing uses the browser's speech recognition when it has one (live captions); otherwise it records and the
// server transcribes with Gemini. Speaking uses the browser's speech synthesis.

export type Phase = "idle" | "listening" | "thinking" | "speaking";
export type Turn = { role: "user" | "assistant"; text: string };
export type VoicePrefs = { voice: string; rate: number };

type Events = {
  phase: (p: Phase) => void;
  heard: (text: string) => void;
  answer: (text: string) => void;
  error: (message: string) => void;
  /** The server wants the passcode (off localhost). */
  passcode: () => void;
  session: (on: boolean) => void;
  /** 0–1, for the orb. */
  level: (v: number) => void;
};

// Minimal typing for the Web Speech API (not in TypeScript's DOM lib everywhere).
type SpeechResultEvent = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onsoundstart: (() => void) | null;
  start: () => void;
  abort: () => void;
};
const recognitionCtor = (): (new () => Recognition) | null => {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

const MIC_DENIED = "KoreFi needs the microphone. Allow it in your browser settings, then tap the orb again.";
const hasSpeech = () => typeof window !== "undefined" && "speechSynthesis" in window;

export class VoiceLoop {
  phase: Phase = "idle";
  active = false;
  muted = false;
  prefs: VoicePrefs = { voice: "", rate: 1 };
  /** Sent as x-korefi-passcode; the deployed site needs it (MOBILE_PASSCODE). */
  passcode = "";
  private history: Turn[] = [];
  private rec: Recognition | null = null;
  private stopRecording: (() => void) | null = null;

  constructor(private on: Events) {}

  // ── Controls ──

  start() {
    this.unlockSpeech();
    this.active = true;
    this.on.session(true);
    this.setMuted(false);
    this.listen();
  }

  stop() {
    this.active = false;
    this.on.session(false);
    this.stopListening();
    if (hasSpeech()) speechSynthesis.cancel();
    this.setPhase("idle");
  }

  /** Tap on the orb: start, interrupt the answer, or listen again after unmuting. */
  tap() {
    if (!this.active) return this.start();
    if (this.phase === "speaking") return speechSynthesis.cancel(); // its end handler listens again
    if (this.phase === "idle") this.listen();
  }

  toggleMute() {
    this.setMuted(!this.muted);
    if (!this.active) return;
    if (this.muted && this.phase === "listening") {
      this.stopListening();
      this.setPhase("idle");
    } else if (!this.muted && this.phase === "idle") this.listen();
  }

  /** A suggested question, asked as if spoken. */
  askText(text: string) {
    if (!this.active) {
      this.unlockSpeech();
      this.active = true;
      this.on.session(true);
    }
    this.stopListening();
    this.on.heard(text);
    void this.ask({ text });
  }

  // ── Internals ──

  private setPhase(p: Phase) {
    this.phase = p;
    this.on.phase(p);
  }

  private setMuted(m: boolean) {
    this.muted = m;
  }

  /** iOS only lets a page speak after a tap: speak nothing inside the tap to unlock it. */
  private unlockSpeech() {
    if (hasSpeech()) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
  }

  private listenAgain() {
    if (this.active && !this.muted) this.listen();
    else if (this.active) this.setPhase("idle");
  }

  private stopListening() {
    this.rec?.abort();
    this.rec = null;
    this.stopRecording?.();
  }

  private listen() {
    if (!this.active || this.muted) return;
    this.setPhase("listening");
    this.on.answer("");
    const Ctor = recognitionCtor();
    if (Ctor) return this.recognise(Ctor);
    void this.record().then((blob) => {
      if (blob && this.active) void this.ask({ audio: blob });
      else if (this.active && !this.muted) this.listen();
    });
  }

  private recognise(Ctor: new () => Recognition) {
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    let finalText = "";
    r.onsoundstart = () => this.on.level(0.4);
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      this.on.heard((finalText + interim).trim());
      this.on.level(0.5 + Math.random() * 0.4);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") this.fail(MIC_DENIED);
    };
    r.onend = () => {
      if (this.rec === r) this.rec = null;
      if (!this.active || this.phase !== "listening") return;
      const text = finalText.trim();
      if (text) void this.ask({ text });
      else if (!this.muted) setTimeout(() => this.phase === "listening" && this.listen(), 250); // silence: keep listening
    };
    this.rec = r;
    try {
      r.start();
    } catch {}
  }

  /** Records until 1.2 s of silence after speech (or 15 s); null if nothing was said in 8 s. */
  private async record(): Promise<Blob | null> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      this.fail(MIC_DENIED);
      return null;
    }
    return new Promise((resolve) => {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const started = Date.now();
      let spoke = false;
      let quietSince = 0;
      let done = false;

      const cleanup = (keep: boolean) => {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        resolve(keep && spoke && chunks.length ? new Blob(chunks, { type: mr.mimeType }) : null);
      };
      const finish = (keep: boolean) => {
        if (done) return;
        done = true;
        clearInterval(timer);
        this.stopRecording = null;
        if (mr.state === "inactive") return cleanup(keep);
        mr.onstop = () => cleanup(keep);
        mr.stop();
      };

      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mr.start(250);
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const b of buf) sum += ((b - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        this.on.level(Math.min(1, rms * 6));
        const now = Date.now();
        if (rms > 0.04) {
          spoke = true;
          quietSince = 0;
        } else if (spoke) {
          quietSince ||= now;
          if (now - quietSince > 1200) finish(true);
        }
        if (now - started > 15000) finish(true);
        if (!spoke && now - started > 8000) finish(false); // nothing said: start a fresh take
      }, 60);
      this.stopRecording = () => finish(false);
    });
  }

  private async ask(input: { text: string } | { audio: Blob }) {
    this.setPhase("thinking");
    this.on.answer("");
    try {
      let res: Response;
      if ("text" in input) {
        res = await fetch("/api/moncafe/assistant", { method: "POST", headers: { "Content-Type": "application/json", "x-korefi-passcode": this.passcode }, body: JSON.stringify({ text: input.text, history: this.history }) });
      } else {
        const form = new FormData();
        form.append("audio", input.audio, "question");
        form.append("history", JSON.stringify(this.history));
        res = await fetch("/api/moncafe/assistant", { method: "POST", headers: { "x-korefi-passcode": this.passcode }, body: form });
      }
      const data = (await res.json().catch(() => null)) as { heard?: string; answer?: string; error?: string } | null;
      if (res.status === 401 && (data as { passcode?: boolean } | null)?.passcode) {
        this.stop();
        return this.on.passcode();
      }
      if (!res.ok || !data) throw new Error(data?.error ?? (res.status === 404 ? "The assistant needs the KoreFi server (npm run dev); it doesn't run on the static site." : `Error ${res.status}`));
      if (!this.active) return;
      if (!data.answer) {
        this.on.heard("");
        return this.listenAgain();
      }
      this.on.heard(data.heard ?? "");
      this.history = [...this.history, { role: "user" as const, text: data.heard ?? "" }, { role: "assistant" as const, text: data.answer }].slice(-8);
      this.on.answer(data.answer);
      this.setPhase("speaking");
      await this.speak(data.answer);
      this.listenAgain();
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
    }
  }

  private speak(text: string) {
    return new Promise<void>((resolve) => {
      if (!hasSpeech() || !text) return resolve();
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = speechSynthesis.getVoices().find((x) => x.voiceURI === this.prefs.voice);
      if (v) u.voice = v;
      u.lang = v?.lang ?? "en-US";
      u.rate = this.prefs.rate;
      u.onboundary = () => this.on.level(0.55 + Math.random() * 0.3);
      u.onend = () => resolve();
      u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }

  private fail(message: string) {
    this.on.error(message);
    this.stop();
  }
}

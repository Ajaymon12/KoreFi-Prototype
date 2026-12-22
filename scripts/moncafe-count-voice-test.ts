// Checks the count call's microphone (components/moncafe/mobile/countVoice) with a pretend phone, Google and server: nothing
// said while a reply is on its way is lost, and KoreFi waits for a pause.
// Run: npx tsx scripts/moncafe-count-voice-test.ts
import assert from "node:assert/strict";
import type { Line, Said } from "../src/components/moncafe/mobile/countVoice";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const open: Socket[] = [];
const onPage: Record<string, () => void> = {};
const heardBy: Record<string, Set<() => void>> = {};
const tell = (k: string) => [...(heardBy[k] ?? [])].forEach((f) => f());
let mic: { onmessage?: (e: { data: { pcm: Int16Array; rms: number } }) => void } = {};
class Socket {
  static OPEN = 1;
  readyState = 1;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  constructor() {
    open.push(this);
    setTimeout(() => this.onopen?.());
  }
  send(m: string) {
    if (m.includes("setup")) setTimeout(() => this.onmessage?.({ data: '{"setupComplete":{}}' }));
  }
  close() {}
}
const nothing = () => ({ connect() {}, port: {} });
const put = (o: Record<string, unknown>) => Object.entries(o).forEach(([k, value]) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }));
put({
  window: { addEventListener: (k: string, f: () => void) => void (heardBy[k] ??= new Set()).add(f), removeEventListener: (k: string, f: () => void) => void heardBy[k]?.delete(f) },
  document: { hidden: false, addEventListener: (k: string, f: () => void) => void (onPage[k] = f), removeEventListener() {} },
  navigator: { mediaDevices: { getUserMedia: async () => ({ getAudioTracks: () => [{}], getTracks: () => [] }) } },
  AudioContext: class {
    currentTime = 0;
    state = "running";
    audioWorklet = { addModule: async () => {} };
    resume = async () => {};
    close = async () => {};
    createMediaStreamSource = nothing;
  },
  AudioWorkletNode: class {
    port = {};
    constructor() {
      mic = this.port;
    }
  },
  WebSocket: Socket,
  // Google's address, and nothing else: no recordings and no backup voice, so lines are silent.
  fetch: async (_: string, o?: { body?: string }) => (o?.body?.includes("hear") ? Response.json({ url: "ws://x", setup: {} }) : new Response("", { status: 404 })),
});
const hears = (text: string, done = true) => open.at(-1)?.onmessage?.({ data: JSON.stringify({ serverContent: { [done ? "inputTranscription" : "interimInputTranscription"]: { text } } }) });

async function call(reply: (text: string) => Partial<Line>, slow: number, first: Partial<Line> = { listing: true }, model: "free" | "openai" = "free") {
  const { CountVoice } = await import("../src/components/moncafe/mobile/countVoice");
  const got: string[] = [];
  const phases: string[] = [];
  let busy = 0;
  const line = (l: Partial<Line>): Line => ({ answer: "", sig: "", end: false, ...l });
  const v = new CountVoice(
    { phase: (p) => phases.push(p), hearing() {}, voice() {}, waited() {}, stopped: (why) => phases.push(`stopped ${why}`) },
    async (s: Said) => {
      assert.equal(++busy, 1, "one request at a time");
      await wait(slow);
      busy--;
      const text = "text" in s ? s.text : `clip ${s.audio.type}`;
      const r = reply(text); // Throws when there's no signal.
      got.push(text);
      return line(r);
    },
    "aoede",
    model,
  );
  await v.start(async () => line({ answer: "Hi.", ...first }));
  phases.length = 0;
  return { v, got, phases };
}

void (async () => {
  // Four things said during one slow reply all arrive, in order, and the microphone never closes.
  {
    const { v, got, phases } = await call(() => ({ listing: true }), 300);
    for (const t of ["whole milk 6", "oat milk 4", "matcha 1", "tofu 7"]) {
      hears(t);
      await wait(40);
    }
    await wait(1400);
    assert.deepEqual(got, ["whole milk 6", "oat milk 4", "matcha 1", "tofu 7"]);
    assert.deepEqual(phases, [], "still listening");
    // They can take their time: a walk to the freezer isn't a reason to start asking.
    await wait(11_000);
    assert.equal(got.length, 4);
    assert.deepEqual(phases, []);
    v.stop();
  }
  // A question waits while they're still talking, and goes away if they've answered it.
  {
    const { v, got, phases } = await call((t) => (t === "6" ? { listing: true, loose: true, answer: "Which item is that for?" } : { listing: true }), 50);
    hears("6");
    hears("whole", false);
    await wait(500);
    assert.deepEqual(phases, [], "not over their words");
    hears("whole milk");
    await wait(900);
    assert.deepEqual(phases, [], "answered already");
    hears("6");
    await wait(500);
    assert.ok((phases as string[]).includes("speaking"), "asked after the pause");
    assert.deepEqual(got, ["6", "whole milk", "6"]);
    v.stop();
  }
  // The other calls take turns, as before.
  {
    const { v, got, phases } = await call(() => ({ answer: "OK." }), 50, {});
    hears("I'm late");
    hears("lost, KoreFi is thinking");
    await wait(400);
    assert.deepEqual(got, ["I'm late"]);
    assert.deepEqual(phases, ["thinking", "speaking", "listening"]);
    v.stop();
  }
  // The paid model: nothing is streamed, silence is never sent, and each thing said is one clip.
  {
    const before = open.length;
    const { v, got, phases } = await call(() => ({ listing: true }), 50, { listing: true }, "openai");
    const sound = (n: number, rms: number) => Array.from({ length: n }).forEach(() => mic.onmessage!({ data: { pcm: new Int16Array(640), rms } }));
    sound(200, 0);
    await wait(100);
    assert.deepEqual(got, [], "silence isn't sent");
    sound(20, 0.1);
    sound(30, 0);
    sound(20, 0.1);
    sound(30, 0);
    await wait(300);
    assert.deepEqual(got, ["clip audio/wav", "clip audio/wav"]);
    assert.deepEqual(phases, [], "still listening");
    assert.equal(open.length, before, "no live connection");
    v.stop();
  }
  // No signal: they carry on, and all of it is sent in order once there is.
  {
    const { NoSignal } = await import("../src/components/moncafe/mobile/signal");
    let up = true;
    const { v, got, phases } = await call(() => { if (!up) throw new NoSignal(); return { listing: true }; }, 20);
    hears("tofu 7");
    await wait(100);
    up = false;
    tell("offline");
    const sound = (n: number, rms: number) => Array.from({ length: n }).forEach(() => mic.onmessage!({ data: { pcm: new Int16Array(640), rms } }));
    for (let i = 0; i < 2; i++) {
      sound(20, 0.1);
      sound(30, 0);
    }
    await wait(100);
    up = true;
    const before = open.length;
    tell("online");
    await wait(3600);
    assert.deepEqual(got, ["tofu 7", "clip audio/wav", "clip audio/wav"]);
    assert.ok(!phases.join().includes("stopped"), "the call goes on");
    assert.equal(open.length, before + 1, "listening live again");
    hears("cilantro 3");
    await wait(100);
    assert.equal(got.at(-1), "cilantro 3");
    // The phone locks, and they come back.
    const page = document as unknown as { hidden: boolean };
    page.hidden = true;
    onPage.visibilitychange();
    page.hidden = false;
    onPage.visibilitychange();
    await wait(200);
    hears("ground pork 2");
    await wait(100);
    assert.equal(got.at(-1), "ground pork 2");
    assert.ok(!phases.join().includes("stopped"));
    v.stop();
  }
  console.log("✓ the count call's microphone");
  process.exit(0);
})();

// Checks a call on OpenAI's live voice (components/moncafe/mobile/liveVoice) with a pretend phone and a pretend OpenAI:
// nothing leaves this computer and nothing is billed. Run: npx tsx scripts/moncafe-live-voice-test.ts
import assert from "node:assert/strict";
import type { CountVoice, Line, Said } from "../src/components/moncafe/mobile/countVoice";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let loud = 0;
let available = true;
let mics = 0;
const onPage: Record<string, () => void> = {};
type Sent = { type: string; content?: string; delegation_id?: string | null };
class Channel {
  readyState = "open";
  sent: Sent[] = [];
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  send(m: string) {
    this.sent.push(JSON.parse(m));
    if (m.includes("session.close")) setTimeout(() => this.says({ type: "session.closed" }));
  }
  says(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}
class Peer {
  static last: Peer;
  channel = new Channel();
  closed = false;
  iceGatheringState = "complete";
  connectionState = "connected";
  localDescription = { sdp: "v=0" };
  ontrack?: (e: object) => void;
  constructor() {
    Peer.last = this;
  }
  createDataChannel = () => this.channel;
  addTrack() {}
  createOffer = async () => ({});
  setLocalDescription = async () => {};
  setRemoteDescription = async () => {
    this.ontrack?.({ streams: [{}] });
    setTimeout(() => this.channel.says({ type: "session.started" }));
  };
  close() {
    this.closed = true;
  }
}
const put = (o: Record<string, unknown>) => Object.entries(o).forEach(([k, value]) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }));
put({
  window: {},
  document: { hidden: false, addEventListener: (k: string, f: () => void) => void (onPage[k] = f), removeEventListener() {} },
  navigator: { mediaDevices: { getUserMedia: async () => (mics++, { getAudioTracks: () => [{}], getTracks: () => [{ stop: () => mics-- }] }) } },
  AudioContext: class {
    state = "running";
    resume = async () => {};
    close = async () => void (this.state = "closed");
    createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (a: Float32Array) => a.fill(loud) });
    createMediaStreamSource = () => ({ connect() {} });
  },
  Audio: class {
    muted = false;
    play = async () => {};
    pause() {}
  },
  RTCPeerConnection: Peer,
  fetch: async () => (available ? Response.json({ sdp: "v=0" }) : Response.json({ error: "no" }, { status: 503 })),
});

async function call(reply: (text: string) => Partial<Line>, first: Partial<Line> = { listing: true }, own: (text: string) => Partial<Line> = () => ({ listing: true })) {
  const checked: string[] = [];
  const { LiveVoice } = await import("../src/components/moncafe/mobile/liveVoice");
  const got: string[] = [];
  const phases: string[] = [];
  const captions: string[] = [];
  const free: string[] = [];
  let busy = 0;
  const line = (l: Partial<Line>): Line => ({ answer: "", sig: "", end: false, ...l });
  const v = new LiveVoice(
    { phase: (p) => phases.push(p), hearing() {}, saying: (t) => captions.push(t), voice() {}, waited() {}, stopped: (why) => phases.push(`stopped ${why}`) },
    async (s: Said) => {
      if ("voice" in s) return checked.push(s.text), line(own(s.text));
      if ("ask" in s) return line({ answer: `Answer to ${s.text}` });
      assert.equal(++busy, 1, "one request at a time");
      await wait(100);
      busy--;
      const text = "text" in s ? s.text : "";
      got.push(text);
      return line(reply(text));
    },
    () => ({ start: async () => void free.push("start"), stop: () => free.push("stop"), setMuted() {} }) as unknown as CountVoice,
  );
  loud = 0;
  await v.start(async () => line({ answer: "Hi Nora.", ...first }));
  await wait(50);
  const { channel } = Peer.last;
  const said = () => channel.sent.filter((m) => m.type === "session.commentary.append").map((m) => m.content);
  const hears = (...words: string[]) => words.forEach((delta) => channel.says({ type: "session.input_transcript.delta", delta }));
  const speaks = async (ms: number) => ((loud = 0.2), await wait(ms), (loud = 0), await wait(1000));
  return { v, checked, got, phases, captions, free, channel, said, hears, speaks, peer: Peer.last };
}

const tests = [
  async function list() {
    const c = await call((t) => (t === "six" ? { listing: true, loose: true, answer: "Which item is that for?" } : { listing: true }));
    assert.deepEqual(c.said(), ["Hi Nora."], "our greeting, in our words");
    await c.speaks(300);
    assert.deepEqual(c.phases, ["thinking", "speaking", "listening"]);
    // Pieces of one sentence go together, and a saved count is met with silence.
    c.hears("whole", " milk", " 6");
    await wait(300);
    c.hears(", oat milk 4");
    await wait(1400);
    assert.deepEqual(c.got, ["whole milk 6, oat milk 4"]);
    assert.equal(c.said().length, 1);
    // OpenAI wants to look something up: it's told, silently, not to announce it.
    c.channel.says({ type: "session.delegation.created", delegation: { id: "d1" } });
    assert.deepEqual(c.channel.sent.at(-1), { type: "session.thinking.append", delegation_id: "d1", content: "" });
    // If what they said was a question, OpenAI gets the answer to say.
    c.hears(" how big is a bag of pork?");
    c.channel.says({ type: "session.delegation.created", delegation: { id: "d2" } });
    await wait(20);
    assert.deepEqual(c.channel.sent.at(-1), { type: "session.commentary.append", delegation_id: "d2", content: "Answer to how big is a bag of pork?" });
    await wait(1200);
    c.got.pop();
    // Its own answers are on the screen as they're said.
    for (const delta of ["Ten", " pounds."]) c.channel.says({ type: "session.output_transcript.delta", delta });
    assert.deepEqual(c.captions.slice(-2), ["Ten", "Ten pounds."]);
    // Muted: nothing is taken down.
    c.v.setMuted(true);
    c.hears("a private chat");
    await wait(1200);
    assert.equal(c.got.length, 1);
    c.v.setMuted(false);
    c.hears("six");
    await wait(1400);
    assert.equal(c.said().at(-1), "Which item is that for?");
    // Hanging up closes the session, which is what stops the bill.
    c.v.stop();
    assert.equal(c.channel.sent.at(-1)!.type, "session.close");
    await wait(50);
    assert.ok(c.peer.closed);
    assert.ok(!c.phases.join().includes("stopped"), "hanging up isn't a dropped call");
  },
  async function goodbye() {
    const c = await call(() => ({ answer: "Thanks, Nora.", end: true }));
    await c.speaks(200);
    c.v.say("Yes, that's right");
    await wait(300);
    assert.equal(c.said().at(-1), "Thanks, Nora.");
    assert.ok(!c.peer.closed, "the goodbye is heard first");
    await c.speaks(300);
    await wait(200);
    assert.equal(c.phases.at(-1), "stopped end");
    assert.equal(c.channel.sent.at(-1)!.type, "session.close");
  },
  async function fallback() {
    available = false;
    const c = await call(() => ({}));
    assert.deepEqual(c.free, ["start"], "the free voice takes the call");
    assert.ok(c.peer.closed);
    c.v.stop();
    assert.deepEqual(c.free, ["start", "stop"]);
    available = true;
  },
  async function notes() {
    // What's counted goes to OpenAI quietly, once for each change.
    const c = await call(() => ({ listing: true, note: "Counted so far: tofu 7." }));
    c.hears("tofu 7");
    await wait(1200);
    c.hears("behind you");
    await wait(1200);
    assert.deepEqual(c.channel.sent.filter((m) => m.type === "session.thinking.append").map((m) => m.content), ["Counted so far: tofu 7."]);
    c.v.stop();
  },
  async function stop() {
    // OpenAI can't be told to stop at once, so the phone goes quiet by itself and hangs up, with no goodbye.
    const c = await call(() => ({ listing: true }));
    const player = () => (c.v as unknown as { player: { muted: boolean } }).player;
    loud = 0.2;
    await wait(250);
    c.hears("KoreFi, stop");
    assert.ok(player().muted, "quiet at the word");
    await wait(1200);
    assert.equal(c.phases.at(-1), "stopped you");
    assert.equal(c.channel.sent.at(-1)!.type, "session.close");
    assert.deepEqual(c.got, []);
    // What came before it is kept.
    const d = await call(() => ({ listing: true }));
    d.hears("tofu 3 and stop");
    await wait(1300);
    assert.deepEqual([d.got, d.phases.at(-1)], [["tofu 3"], "stopped you"]);
    // "Stop talking" is only quiet: the call goes on.
    const e = await call(() => ({ listing: true }));
    e.hears("stop talking");
    await wait(1200);
    assert.match(e.channel.sent.at(-1)!.content!, /^Stop speaking now/);
    e.hears("tofu 3");
    await wait(1200);
    assert.deepEqual(e.got, ["tofu 3"]);
    assert.ok(!e.phases.join().includes("stopped"));
    e.v.stop();
    await wait(50);
  },
  async function agrees() {
    // What the voice says itself is checked against the count, and a difference is asked about.
    const c = await call(() => ({ listing: true }), { listing: true }, (t) => (t.includes("five") ? { listing: true, answer: "I have tofu at 3 units. Change it to 5?" } : { listing: true }));
    await c.speaks(200);
    for (const delta of ["Got it, five", " tofu."]) c.channel.says({ type: "session.output_transcript.delta", delta });
    await wait(1500);
    assert.deepEqual(c.checked, ["Got it, five tofu."]);
    assert.equal(c.said().at(-1), "I have tofu at 3 units. Change it to 5?");
    c.v.stop();
    await wait(50);
  },
  async function dropped() {
    const c = await call(() => ({}));
    c.channel.says({ type: "session.closed" });
    assert.deepEqual(c.free, ["start"], "the free voice carries on");
    assert.ok(!c.phases.join().includes("stopped"));
    c.v.stop();
  },
  async function locked() {
    // The phone locks: the paid connection closes at once, and opens again when they're back.
    const c = await call(() => ({ listing: true }));
    c.hears("tofu 7");
    const page = document as unknown as { hidden: boolean };
    const clock = c.v as unknown as { began: number; opened: number };
    const { began, opened } = clock;
    assert.ok(began > 0);
    page.hidden = true;
    onPage.visibilitychange();
    assert.equal(c.channel.sent.at(-1)!.type, "session.close");
    await wait(200);
    assert.deepEqual(c.got, ["tofu 7"], "what they had said is saved");
    page.hidden = false;
    onPage.visibilitychange();
    await wait(200);
    assert.notEqual(Peer.last, c.peer);
    assert.equal(clock.began, began, "the ten-minute limit is for the whole call");
    assert.ok(clock.opened > opened, "the cost is for each connection");
    assert.ok(!c.phases.join().includes("stopped"));
    assert.deepEqual(c.free, []);
    c.v.stop();
    await wait(50);
  },
  async function forgotten() {
    const real = performance.now.bind(performance);
    const c = await call(() => ({}));
    performance.now = () => real() + 121_000;
    await wait(250);
    performance.now = real;
    assert.equal(c.phases.at(-1), "stopped lost", "two quiet minutes");
    assert.equal(c.channel.sent.at(-1)!.type, "session.close");
  },
];
void (async () => {
  for (const t of tests) {
    await t();
    assert.equal(mics, 0, `${t.name}: the microphone is off`);
  }
  console.log("✓ a call on OpenAI Live");
  process.exit(0);
})().catch((e) => (console.error(e), process.exit(1)));

// Checks the model choices (lib/moncafe/models): paid ones only when asked for, the free one when they fail, daily limits,
// only from our own page, and no key in what's logged or sent to the phone. Every request is pretend: nothing leaves this computer and nothing is billed.
// Run: npx tsx scripts/moncafe-models-test.ts
import assert from "node:assert/strict";
import { chatModelId, hearingId } from "../src/lib/moncafe/models";

const KEY = "sk-pretend-not-a-real-key";
process.env.AI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
process.env.AI_API_KEY = "pretend";
delete process.env.OPENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.DEMO_USERS;
delete process.env.GATE_SECRET;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const went: string[] = [];
let answer: () => Response | Promise<Response> = () => Response.json({ text: " paid words " });
let sent: RequestInit | undefined;
globalThis.fetch = (async (url: string, o?: RequestInit) => {
  const host = new URL(url).host;
  went.push(host);
  if (host === "api.openai.com" || host === "api.anthropic.com") return (sent = o), answer();
  if (url.endsWith("/chat/completions")) return Response.json({ choices: [{ message: { content: "free answer" } }] });
  if (host === "generativelanguage.googleapis.com") return Response.json({ candidates: [{ content: { parts: [{ text: "free words" }] } }] });
  throw new Error(`unexpected request to ${host}`);
}) as typeof fetch;
const logged: string[] = [];
console.warn = (...a: unknown[]) => void logged.push(a.join(" "));
const paidUse: string[] = [];
console.info = (...a: unknown[]) => void paidUse.push(a.join(" "));

void (async () => {
  const { hearWith } = await import("../src/lib/moncafe/server/hearing");
  const clip = Buffer.alloc(32_000 * 6); // 6 seconds
  const heard = async (model: "free" | "openai", type = "audio/wav", audio = clip) => ((went.length = 0), { words: await hearWith(model, audio, type), went: went.join() });
  const FREE = { words: "free words", went: "generativelanguage.googleapis.com" };
  const PAID = { words: "paid words", went: "api.openai.com" };
  const BOTH = { words: "free words", went: "api.openai.com,generativelanguage.googleapis.com" };

  for (const v of [undefined, null, "", "OPENAI", "gpt", {}]) assert.equal(hearingId(v), "free");
  assert.equal(hearingId("live"), "live");
  for (const v of [undefined, "claude", "OPUS", {}]) assert.equal(chatModelId(v), "free");

  // No key: chosen or not, it's free.
  assert.deepEqual(await heard("openai"), FREE);

  process.env.OPENAI_API_KEY = KEY;
  assert.deepEqual(await heard("free"), FREE, "a key alone doesn't switch it on");
  assert.deepEqual(await heard("openai"), PAID);
  const form = sent!.body as FormData;
  assert.equal(form.get("model"), "gpt-transcribe");
  assert.equal((form.get("file") as File).name, "speech.wav");
  for (const [type, name] of [["audio/webm", "speech.webm"], ["audio/mp4", "speech.m4a"]]) {
    assert.deepEqual(await heard("openai", type), PAID);
    assert.equal(((sent!.body as FormData).get("file") as File).name, name);
  }
  assert.deepEqual(await heard("openai", "audio/strange"), FREE);
  assert.deepEqual(await heard("openai", "audio/wav", Buffer.alloc(4_000_001)), FREE, "too big");

  // It fails: the free one hears, and the key isn't logged even when OpenAI repeats it.
  answer = () => Response.json({ error: { message: `Incorrect API key provided: ${KEY}` } }, { status: 401 });
  assert.deepEqual(await heard("openai"), BOTH);
  answer = () => Promise.reject(new Error("network"));
  assert.deepEqual(await heard("openai"), BOTH);
  assert.equal(logged.length, 2);
  assert.ok(!logged.join().includes(KEY));

  // An hour a day, then free.
  answer = () => Response.json({ text: "paid words" });
  let paid = 0;
  while ((await heard("openai", "audio/webm")).went === PAID.went) assert.ok(++paid < 40, "there's a limit");
  assert.ok(paid >= 25);
  assert.deepEqual(await heard("openai", "audio/webm"), FREE);

  // ── Claude, for questions ──
  const { answerStaff } = await import("../src/lib/moncafe/server/staffGuide");
  const { STARTER } = await import("../src/lib/moncafe/server/knowledge");
  const asked = async (m?: "free" | "haiku" | "opus") => ((went.length = 0), { words: await answerStaff("How do I make a matcha latte?", STARTER, m), went: went.join() });
  const FREE_ANSWER = { words: "free answer", went: "generativelanguage.googleapis.com" };
  const says = (text: string, stop_reason = "end_turn") => (answer = () => Response.json({ stop_reason, content: [{ type: "thinking", thinking: "" }, { type: "text", text }] }));
  says("Two grams.");
  assert.deepEqual(await asked("haiku"), FREE_ANSWER, "no key");
  process.env.ANTHROPIC_API_KEY = KEY;
  assert.deepEqual(await asked(), FREE_ANSWER, "a key alone doesn't switch it on");
  for (const [id, model] of [["haiku", "claude-haiku-5-5"], ["opus", "claude-opus-5-6"]] as const) {
    assert.deepEqual(await asked(id), { words: "Two grams.", went: "api.anthropic.com" });
    const body = JSON.parse(sent!.body as string);
    assert.equal(body.model, model);
    assert.ok(body.system.includes("<staff_guide>"));
  }
  says("SKIP");
  assert.deepEqual(await asked("haiku"), { words: null, went: "api.anthropic.com" });
  logged.length = 0;
  says("", "refusal");
  assert.equal((await asked("haiku")).words, "free answer");
  answer = () => Response.json({ error: { message: KEY } }, { status: 401 });
  assert.equal((await asked("opus")).words, "free answer");
  assert.equal(logged.length, 2);

  // The whole way from the chat, on a copy with no database: the built-in guide, not an error.
  const { POST: staffAsk } = await import("../src/app/api/moncafe/staff-ask/route.api");
  const chat = async (chatModel: string, origin = "http://localhost:3001", host = "localhost:3001") => {
    const body = new FormData();
    body.set("text", "How do I make a matcha latte?");
    body.set("chatModel", chatModel);
    const res = await staffAsk(new Request("http://localhost:3001/api/moncafe/staff-ask", { method: "POST", headers: { host, origin }, body }));
    return { status: res.status, ...((await res.json()) as { answer?: string }) };
  };
  says("Two grams.");
  assert.deepEqual(await chat("haiku"), { status: 200, answer: "Two grams." });
  assert.deepEqual(await chat("free"), { status: 200, answer: "free answer" });
  assert.deepEqual(await chat("haiku", "https://evil.example"), { status: 200, answer: "free answer" }, "another site can't spend");
  assert.equal((await chat("haiku", "https://korefi.example", "korefi.example")).status, 503, "never open on a hosted site");

  // ── The desktop chat: Claude looks things up, gets its own blocks back unchanged, and never answers for another site ──
  const { chatAgent } = await import("../src/lib/moncafe/server/agent");
  const { chatModels, pickedModel } = await import("../src/lib/moncafe/server/chatModels");
  const from = (origin: string) => new Request("http://localhost:3001/api/moncafe/chat", { method: "POST", headers: { host: "localhost:3001", origin } });
  const ours = from("http://localhost:3001");
  assert.deepEqual([pickedModel(ours, "haiku"), pickedModel(ours, "opus"), pickedModel(ours, "free"), pickedModel(ours, "gemini-3.5-flash"), pickedModel(from("https://evil.example"), "opus")], ["haiku", "opus", undefined, undefined, undefined]);
  assert.deepEqual(chatModels().map((m) => [m.name, m.off]), [["Google", undefined], ["Claude Haiku", undefined], ["Claude Opus", undefined]]);
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(pickedModel(ours, "opus"), undefined, "no key");
  assert.deepEqual(chatModels().map((m) => m.off), [undefined, "Not set up yet", "Not set up yet"]);
  process.env.ANTHROPIC_API_KEY = KEY;
  const turns: { model: string; system: string; tools: unknown[]; tool_choice: { type: string }; messages: { role: string; content: unknown }[] }[] = [];
  const look = [{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id: "t1", name: "get_sales", input: { period: "last_week" } }, { type: "tool_use", id: "t2", name: "no_such_tool", input: {} }];
  answer = () => {
    turns.push(JSON.parse(sent!.body as string));
    return Response.json(turns.length === 1 ? { stop_reason: "tool_use", content: look } : { stop_reason: "end_turn", content: [{ type: "text", text: "Sales were fine." }] });
  };
  const chatted = await chatAgent("Sales last week?", [{ role: "assistant", text: "Hello" }, { role: "user", text: "Hi" }, { role: "assistant", text: "Yes?" }], new Date(), false, "opus");
  assert.equal(chatted.text, "Sales were fine.");
  assert.equal(chatted.model, "claude-opus-5-6");
  assert.deepEqual(chatted.tools.map((t) => [t.tool, t.ok]), [["get_sales", true], ["no_such_tool", false]]);
  assert.deepEqual(turns[0].messages.map((m) => m.role), ["user", "assistant", "user"], "starts with the owner");
  assert.ok(turns[0].system.length > 100 && turns[0].tools.length > 3);
  assert.deepEqual(turns[1].messages.slice(0, 3), turns[0].messages);
  assert.deepEqual(turns[1].messages[3], { role: "assistant", content: look });
  assert.deepEqual((turns[1].messages[4].content as { tool_use_id: string }[]).map((b) => b.tool_use_id), ["t1", "t2"], "both results in one message");
  // It never stops looking: told to answer on the last round, with the tools still there.
  turns.length = 0;
  answer = () => (turns.push(JSON.parse(sent!.body as string)), Response.json(turns.length < 7 ? { stop_reason: "tool_use", content: [look[1]] } : { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] }));
  assert.equal((await chatAgent("Go", [], new Date(), false, "haiku")).text, "Done.");
  assert.deepEqual([turns.length, turns[5].tool_choice.type, turns[6].tool_choice.type, turns[6].tools.length], [7, "auto", "none", turns[0].tools.length]);
  // It fails: says which model to go back to, and doesn't ask the free one by itself.
  went.length = 0;
  answer = () => Response.json({ error: { message: KEY } }, { status: 401 });
  await assert.rejects(chatAgent("Go", [], new Date(), false, "opus"), /^Error: Claude Opus isn't available right now\. Switch to Google/);
  answer = () => Response.json({ stop_reason: "refusal", content: [] });
  await assert.rejects(chatAgent("Go", [], new Date(), false, "opus"), /Switch to Google/);
  assert.deepEqual(went, ["api.anthropic.com", "api.anthropic.com"]);

  // ── OpenAI Live, and who may ask ──
  const { POST: live } = await import("../src/app/api/moncafe/count-call/live/route.api");
  const { GET } = await import("../src/app/api/moncafe/count-call/voice/route.api");
  const { fromOurPage } = await import("../src/lib/moncafe/server/paid");
  const req = (body: unknown, origin = "http://localhost:3001") => new Request("http://localhost:3001/api/moncafe/count-call/live", { method: "POST", headers: { host: "localhost:3001", ...(origin && { origin }) }, body: JSON.stringify(body) });
  const SDP = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
  assert.equal(fromOurPage(req({})), true);
  for (const o of ["", "https://evil.example", "null"]) assert.equal(fromOurPage(req({}, o)), false);
  went.length = 0;
  assert.equal((await live(req({ sdp: SDP }, "https://evil.example"))).status, 403);
  for (const sdp of [undefined, 5, "hello", `${SDP}m=video 9 x\r\n`]) assert.equal((await live(req({ sdp }))).status, 503);
  assert.deepEqual(went, [], "none of those reached OpenAI");
  answer = () => Response.json({ session: { id: "live_1" }, transport: { type: "webrtc", sdp: "v=0 answer" } }, { status: 201 });
  const ok = await live(req({ sdp: SDP }));
  assert.deepEqual(await ok.json(), { sdp: "v=0 answer" });
  const session = JSON.parse(sent!.body as string).session;
  assert.equal(session.model, "gpt-live-1.2");
  assert.equal(session.store, false);
  assert.ok(session.instructions.includes("tofu"));
  assert.ok(!/fewer than|under \d/i.test(session.instructions), "the voice doesn't know the minimums, so it can't call anything low while they count");
  answer = () => Response.json({ error: KEY }, { status: 500 });
  const bad = await live(req({ sdp: SDP }));
  assert.equal(bad.status, 503);
  assert.ok(!(await bad.text()).includes(KEY));
  let calls = 0;
  answer = () => Response.json({ transport: { sdp: "v=0" } });
  while ((await live(req({ sdp: SDP }))).ok) assert.ok(++calls < 20, "there's a limit");
  assert.equal(calls, 10);
  const keys = await (await GET(req({}))).text();
  assert.deepEqual(JSON.parse(keys), { openai: true, claude: true });
  assert.ok(!logged.join().includes(KEY));
  for (const m of ["gpt-transcribe", "claude-haiku-5-5", "claude-opus-5-6", "gpt-live-1.2"]) assert.ok(paidUse.some((l) => l.includes(m)), `${m} use is noted`);
  assert.ok(!paidUse.join().includes(KEY));
  console.log("✓ the models: free by default, paid only when chosen, limited, key never shown");
})();

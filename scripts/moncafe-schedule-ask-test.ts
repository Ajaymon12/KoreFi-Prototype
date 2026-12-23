// The Shifts chat before there's a schedule, and building one from it, on the real routes. The database, the staff sheet
// and the AI are made up here, and nothing leaves this computer.
//   npx tsx scripts/moncafe-schedule-ask-test.ts
// LIVE=1 with AI_BASE_URL, AI_API_KEY and AI_MODEL set asks the real AI instead, and prints what it says.
import assert from "node:assert/strict";
import { ROLES } from "../src/lib/moncafe/knowledge";
import { STARTER } from "../src/lib/moncafe/server/knowledge";

type Row = Record<string, unknown> & { id: string };
const tables: Record<string, Row[]> = { mc_connections: [], mc_flows: [], mc_runs: [], mc_orgs: [{ id: "moncafe", name: "Mon' Cafe" }] };
const at = (r: Row, path: string) => path.split(/->>?/).reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], r);
const live = process.env.LIVE === "1";
const outlets = STARTER.outlets.map((o) => o.name);
const roles = Object.values(ROLES);
const csv = ["Name,Outlet,Role,Days,From,To,Max hours", ...outlets.flatMap((o, x) => Array.from({ length: 14 }, (_, i) => `P${x}x${i} Test,${o},${roles[i % roles.length]},All,6 AM,10 PM,40`))].join("\n");
let says = "";
const asked: string[] = [];
let n = 0;
const outside = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(input instanceof Request ? input.url : input);
  if (u.hostname === "docs.google.com") return new Response(csv);
  if (u.pathname.endsWith("/chat/completions")) {
    asked.push(String(init?.body));
    return live ? outside(input, init) : Response.json({ choices: [{ message: { content: says } }] });
  }
  if (u.hostname !== "db.test") throw new Error(`Not expected: ${u.hostname}`);
  const name = u.pathname.split("/").pop()!;
  const t = (tables[name] ??= []);
  const hit = t.filter((x) => [...u.searchParams].every(([k, v]) => !v.startsWith("eq.") || k === "active" || String(at(x, k)) === v.slice(3)));
  let out = hit;
  if (init?.method === "POST") t.push((out = [{ id: `row${++n}`, created_at: new Date().toISOString(), ...JSON.parse(String(init.body)) }])[0]);
  if (init?.method === "PATCH") hit.forEach((x) => Object.assign(x, JSON.parse(String(init.body))));
  return Response.json(structuredClone(out));
}) as typeof fetch;

async function main() {
  Object.assign(process.env, { SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "test", DEMO_USERS: "boss@x.test:pw", GATE_SECRET: "test-only", ...(!live && { AI_API_KEY: "test", AI_BASE_URL: "http://ai.test", AI_MODEL: "test" }) });
  for (const k of ["TWILIO_ACCOUNT_SID", "SENDBLUE_API_KEY_ID", "RESEND_API_KEY"]) delete process.env[k];
  const { makeSession } = await import("../src/lib/gate");
  const chat = await import("../src/app/api/moncafe/manager/ask/route.api");
  const shifts = await import("../src/app/api/moncafe/manager/shifts/route.api");
  const [mine] = outlets;
  for (const [email, role, name, at] of [["mgr@x.test", "manager", "Priya", mine], ["staff@x.test", "staff", "Vikram", mine], ["far@x.test", "staff", "Farid", outlets[1]], ["all@x.test", "manager", "Anika", ""]]) tables.mc_connections.push({ id: email, org: "moncafe", piece: "workspace-person", name: email, secret: "", meta: { name, role, outlets: at ? [at] : [] }, created_at: "2026-01-01T00:00:00Z" });
  const headers = async (who: string) => ({ host: "localhost", cookie: `kf_gate=${encodeURIComponent(await makeSession(who))}` });
  type Answer = { text: string; buttons?: { label: string; action: { do: string; week: string } }[]; error?: string };
  const history: { role: string; text: string }[] = [];
  const ask = async (text: string, reply: object) => {
    says = JSON.stringify(reply);
    const form = new FormData();
    form.set("chat", "shifts");
    form.set("text", text);
    form.set("history", JSON.stringify(history));
    const res = await chat.POST(new Request("http://localhost/x", { method: "POST", headers: await headers("mgr@x.test"), body: form }));
    const r = (await res.json()) as Answer;
    assert.equal(res.status, 200, r.error);
    history.push({ role: "user", text }, { role: "assistant", text: r.text });
    if (live) console.log(`\n> ${text}\n${r.text}${r.buttons ? `\n[${r.buttons.map((b) => b.label).join("] [")}]` : ""}`);
    return r;
  };
  const tap = async (a: unknown, who = "mgr@x.test") => {
    const res = await shifts.POST(new Request("http://localhost/x", { method: "POST", headers: { ...(await headers(who)), "content-type": "application/json" }, body: JSON.stringify(a) }));
    return { status: res.status, ...((await res.json()) as { text?: string; error?: string; view?: { weeks: { start: string; outlets: { name: string }[] }[] } }) };
  };

  // Every message reaches the AI, with what was said before.
  const hello = await ask("Tell me", { answer: "Nothing is planned yet. What would you like to know?" });
  if (!live) assert.equal(hello.text, "Nothing is planned yet. What would you like to know?");
  await ask("How many baristas do we need on a weekend morning?", { answer: "Two." });
  assert.ok(asked.length === 2 && asked[1].includes("Tell me"));

  // Who works here comes from Users and access: their outlet only, and no emails.
  const team = await ask("Who are my staff, and who is the manager?", { answer: "Vikram. Priya is the manager." });
  assert.ok(asked.at(-1)!.includes("Vikram") && asked.at(-1)!.includes("Priya") && !asked.at(-1)!.includes("Farid") && !asked.at(-1)!.includes("@x.test"));
  assert.ok(asked.at(-1)!.includes(`${mine}: Priya and Anika`), "someone at every outlet is a manager here too");
  if (live) assert.ok(/Vikram/.test(team.text) && /Priya/.test(team.text), team.text);

  // Nothing to build it from: says what's missing, with no button that would only fail.
  const cant = await ask("Can you run it for me", { change: { do: "build" } });
  assert.ok(!cant.buttons && /job, days and hours/i.test(cant.text), cant.text);

  // With the staff list: a button. Asking built nothing.
  tables.mc_connections.push({ id: "sheet1", org: "moncafe", piece: "google-sheets", name: "Staff", secret: "", meta: { sheetUrl: "https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz0123456789/edit" }, created_at: "2026-01-01T00:00:00Z" });
  const can = await ask("I connected the staff sheet. Can you run it for me?", { change: { do: "build" } });
  assert.equal(can.buttons?.[0].action.do, "build", can.text);
  assert.equal(tables.mc_runs.length, 0);
  const a = can.buttons![0].action;

  assert.equal((await tap(a, "staff@x.test")).status, 403, "staff can't build it");
  assert.equal((await tap({ ...a, week: "2020-01-06" })).status, 400, "only next week");
  assert.equal(tables.mc_runs.length, 0);

  // The real agent runs. Telegram isn't connected here: the week is there anyway, and it says what didn't go out.
  const done = await tap(a);
  assert.equal(done.status, 200, done.error);
  if (live) console.log(`\n[Build next week]\n${done.text}`);
  assert.match(done.text!, /is built\..*Staff haven’t been messaged yet\.[\s\S]*Telegram/);
  assert.deepEqual(done.view!.weeks.map((w) => [w.start, w.outlets.map((o) => o.name)]), [[a.week, [mine]]]);
  assert.equal(tables.mc_runs.length, 1);

  // A second tap doesn't build it over the invites, and the chat now answers from the schedule.
  assert.match((await tap(a)).text!, /already built/);
  assert.equal(tables.mc_runs.length, 1);
  const who = await ask("Who’s working on Monday next week?", { answer: "P0x0." });
  assert.ok(asked.at(-1)!.includes("P0x0 Test") && !asked.at(-1)!.includes("P1x0 Test"), "their outlet only");
  if (live) assert.match(who.text, /P0x/);
  assert.match((await ask("Run the schedule agent again", { change: { do: "build" } })).text, /./);
  console.log("\nSchedule chat: all good");
}
main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));

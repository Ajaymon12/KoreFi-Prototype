// Connecting Gmail and emailing managers a shared count, on the real routes with a made-up database and a pretend Google:
// nothing real is sent.   npx tsx scripts/moncafe-gmail-test.ts
import assert from "node:assert/strict";
import type { StockCount } from "../src/lib/moncafe/server/inventory";

type Row = Record<string, unknown> & { id: string; name: string; piece: string; secret: string; meta: Record<string, never> };
let rows: Row[] = [];
let n = 0;
const google = { scope: "openid email https://www.googleapis.com/auth/gmail.send", token: "ok" as "ok" | "ended", send: 200, revoked: [] as string[], sent: [] as string[], asked: [] as URLSearchParams[] };
const jwt = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.x`;
const json = (v: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(v), { status });

globalThis.fetch = (async (to: string, init: { method?: string; body?: string | URLSearchParams } = {}) => {
  const u = new URL(String(to));
  if (u.host === "db.test") {
    const hit = rows.filter((x) => [...u.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(k.split(/->>?/).reduce<unknown>((o, p) => (o as Record<string, unknown> | undefined)?.[p], x)) === v.slice(3)));
    if (init.method === "POST") { const r = { id: `r${++n}`, created_at: new Date().toISOString(), ...JSON.parse(String(init.body)) } as Row; rows.push(r); return json([r]); }
    if (init.method === "PATCH") { hit.forEach((x) => Object.assign(x, JSON.parse(String(init.body)))); return json(hit); }
    if (init.method === "DELETE") { rows = rows.filter((x) => !hit.includes(x)); return json(null, 204); }
    return json(hit);
  }
  const body = init.body instanceof URLSearchParams ? init.body : new URLSearchParams();
  if (u.pathname === "/token") {
    google.asked.push(body);
    if (body.get("grant_type") === "authorization_code") return json({ access_token: "a", refresh_token: "refresh-secret", scope: google.scope, id_token: jwt("cafe@gmail.test") });
    return google.token === "ok" ? json({ access_token: "a" }) : json({ error: "invalid_grant" }, 400);
  }
  if (u.pathname === "/revoke") return google.revoked.push(body.get("token")!), json({});
  if (u.pathname.endsWith("/messages/send")) return google.sent.push(Buffer.from(JSON.parse(String(init.body)).raw, "base64url").toString()), json({ error: { message: "no" } }, google.send);
  throw new Error(`Unexpected call to ${u}`);
}) as never;

const decode = (raw: string) => {
  const parts = raw.split(/--kf-[0-9a-f]+(?:--)?\r\n/).slice(1).map((p) => Buffer.from(p.split("\r\n\r\n")[1] ?? "", "base64").toString());
  const head = raw.split("\r\n\r\n")[0].replace(/\r\n /g, "");
  return { head, to: /^To: (.*)$/m.exec(head)![1].trim(), subject: [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], "base64").toString()).join(""), text: parts[0], html: parts[1] };
};

async function main() {
  console.warn = () => {};
  Object.assign(process.env, { SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "t", DEMO_USERS: "boss@x.test:pw,other@x.test:pw", GATE_SECRET: "test-only", APP_URL: "https://site.test", MONCAFE_ALLOW_REMOTE: "true" });
  for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MONCAFE_COUNT_SHEET", "RESEND_API_KEY"]) delete process.env[k];
  const { makeSession } = await import("../src/lib/gate");
  const { seal, lock, unlock } = await import("../src/lib/moncafe/server/seal");
  const { COUNT_ITEMS } = await import("../src/lib/moncafe/stockList");
  const start = await import("../src/app/api/moncafe/gmail/start/route.api");
  const callback = await import("../src/app/api/moncafe/gmail/callback/route.api");
  const gmail = await import("../src/app/api/moncafe/gmail/route.api");
  const test = await import("../src/app/api/moncafe/gmail/test/route.api");
  const conns = await import("../src/app/api/moncafe/connections/route.api");
  const stock = await import("../src/app/api/moncafe/stock/route.api");

  const person = (email: string, name: string, role: string, outlets: string[]) => rows.push({ id: email, org: "moncafe", piece: "workspace-person", name: email, secret: "", meta: { name, role, outlets } as never, created_at: "2026-01-01T00:00:00Z" });
  person("nitish@x.test", "Nitish", "manager", ["Hyde Park", "Oak Park"]);
  person("ajay@x.test", "Ajay", "manager", []);
  person("far@x.test", "Far", "manager", ["Oak Park"]);
  person("vimal@x.test", "Vimal", "staff", ["Hyde Park"]);
  const req = async (who: string, method = "GET", path = "/api/x", cookie = "", body?: FormData) => new Request(`https://site.test${path}`, { method, headers: { host: "site.test", cookie: `kf_gate=${encodeURIComponent(await makeSession(who))}${cookie && `; ${cookie}`}` }, body });
  const account = () => rows.find((r) => r.piece === "gmail-account");

  assert.equal(unlock(lock("héllo")), "héllo");
  assert.equal(unlock(lock("x").slice(0, -3) + "AAA"), null);

  // Not set up: it says so, and sharing a count still works.
  assert.equal((await start.GET(await req("boss@x.test"))).status, 400);
  const share = async (id: string, counts: Record<string, number>, notes: string[] = []) => {
    const f = new FormData();
    f.set("state", seal("count", { id, outlet: "Hyde Park", person: "Vimal", items: COUNT_ITEMS, counts, na: {}, notes } as unknown as StockCount, 60_000));
    return (await stock.POST(await req("vimal@x.test", "POST", "/api/x", "", f))).status;
  };
  const [oil, shallot] = COUNT_ITEMS;
  assert.equal(await share("1", { [oil.key]: 5 }), 200);
  assert.equal(google.sent.length, 0);

  Object.assign(process.env, { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "shh" });
  for (const who of ["nitish@x.test", "vimal@x.test"]) assert.equal((await start.GET(await req(who))).status, 403, who);
  const begin = async (who: string) => {
    const r = await start.GET(await req(who));
    return { url: new URL(r.headers.get("location")!), cookie: r.headers.get("set-cookie")!.split(";")[0] };
  };
  const a = await begin("boss@x.test");
  assert.equal(a.url.host, "accounts.google.com");
  assert.deepEqual([a.url.searchParams.get("redirect_uri"), a.url.searchParams.get("access_type"), a.url.searchParams.get("scope")], ["https://site.test/api/moncafe/gmail/callback", "offline", "openid email https://www.googleapis.com/auth/gmail.send"]);
  const state = encodeURIComponent(a.url.searchParams.get("state")!);
  const finish = async (who: string, q: string, cookie: string) => new URL((await callback.GET(await req(who, "GET", `/api/moncafe/gmail/callback?${q}`, cookie))).headers.get("location")!, "https://site.test").searchParams;
  // Someone else's link, another browser, another person, a no, and the box left empty.
  assert.match((await finish("boss@x.test", `code=c&state=${state}`, "")).get("problem")!, /another browser/);
  assert.match((await finish("boss@x.test", `code=c&state=${state}`, "kf_gmail=wrong")).get("problem")!, /another browser/);
  assert.match((await finish("other@x.test", `code=c&state=${state}`, a.cookie)).get("problem")!, /another browser/);
  assert.match((await finish("boss@x.test", `code=c&state=${state}x`, a.cookie)).get("problem")!, /another browser/);
  assert.match((await finish("boss@x.test", "error=access_denied", a.cookie)).get("problem")!, /permission/);
  assert.equal(google.asked.length, 0, "Google isn't asked for a key in any of those");
  google.scope = "openid email";
  assert.match((await finish("boss@x.test", `code=c&state=${state}`, a.cookie)).get("problem")!, /tick that box/);
  assert.equal(google.revoked.length, 1);
  assert.equal(account(), undefined);
  google.scope += " https://www.googleapis.com/auth/gmail.send";
  assert.equal((await finish("boss@x.test", `code=c&state=${state}`, a.cookie)).get("connected"), "1");
  assert.equal(account()!.name, "cafe@gmail.test");
  assert.ok(!JSON.stringify(rows).includes("refresh-secret"), "Google's key is never stored readable");
  const shown = JSON.stringify([await (await gmail.GET(await req("boss@x.test"))).json(), await (await conns.GET(await req("boss@x.test"))).json()]);
  assert.ok(shown.includes("cafe@gmail.test") && !shown.includes(account()!.secret) && !shown.includes("shh"), "nor shown");

  assert.equal((await test.POST(await req("nitish@x.test", "POST"))).status, 403);
  assert.equal((await test.POST(await req("boss@x.test", "POST"))).status, 200);
  assert.equal(decode(google.sent.pop()!).to, "cafe@gmail.test");

  // A count: to that outlet's managers only, what's low first.
  assert.equal(await share("2", { [oil.key]: 1, [shallot.key]: 8 }, ["Need <b>cornstarch</b>"]), 200);
  const m = decode(google.sent.pop()!);
  assert.deepEqual(m.to.split(", ").sort(), ["ajay@x.test", "nitish@x.test"]);
  assert.equal(m.subject, "Stock count, Hyde Park: 1 item is low");
  assert.match(m.text, /^Vimal counted 2 of 11 items at Hyde Park on /);
  assert.match(m.text, /Low:\n- Vegetable oil: 1 unit, minimum 2\n/);
  assert.ok(m.text.includes("https://site.test/mobile?stock=Hyde%20Park"));
  assert.ok(m.html.includes("Need &lt;b&gt;cornstarch&lt;/b&gt;") && !m.html.includes("<b>corn"), "notes can't add HTML");
  assert.ok(!/^(To|Bcc):.*vimal/m.test(m.head));

  // Gmail down, then the connection ended by Google: the count is still saved, and Integrations says so.
  google.send = 500;
  assert.equal(await share("3", { [oil.key]: 3 }), 200);
  const view = async () => ((await (await gmail.GET(await req("boss@x.test"))).json()) as { account: { ended: boolean; last: { ok: boolean } } | null }).account;
  assert.deepEqual([(await view())!.last.ok, (await view())!.ended], [false, false]);
  google.send = 200;
  google.token = "ended";
  google.sent = [];
  assert.equal(await share("4", { [oil.key]: 3 }), 200);
  assert.equal(google.sent.length, 0);
  assert.equal((await view())!.ended, true);
  assert.equal((await test.POST(await req("boss@x.test", "POST"))).status, 400);

  google.token = "ok";
  assert.equal((await gmail.DELETE(await req("nitish@x.test", "DELETE"))).status, 403);
  assert.equal((await gmail.DELETE(await req("boss@x.test", "DELETE"))).status, 204);
  assert.deepEqual([account(), google.revoked.at(-1), await view()], [undefined, "refresh-secret", null]);

  const { mime } = await import("../src/lib/moncafe/server/gmail");
  const odd = mime("a@b.test", { to: ["c@d.test"], subject: "Café 🥑 ".repeat(12) + "\r\nBcc: x@y.test", text: "é".repeat(400), html: "<p>x</p>" });
  assert.ok(!/^Bcc:/m.test(odd), "a subject can't add a header");
  assert.ok(odd.split("\r\n").every((l) => l.length <= 200));
  assert.equal(decode(odd).text, "é".repeat(400));
  assert.ok(decode(odd).subject.startsWith("Café 🥑 Café 🥑"));
  console.log("✓ Gmail: connecting safely, only sending, the right managers, and a count is saved whatever Gmail does");
}
void main();

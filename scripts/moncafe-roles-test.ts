// Who may do what (lib/moncafe/people), tried on the real routes and proxy with a made-up database:
//   npx tsx scripts/moncafe-roles-test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";

type Row = Record<string, unknown> & { id: string };
const tables: Record<string, Row[]> = { mc_connections: [], mc_flows: [], mc_runs: [], mc_orgs: [{ id: "moncafe", name: "Mon' Cafe" }, { id: "other-1", name: "Other" }] };
const at = (r: Row, path: string) => path.split(/->>?/).reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], r);
let n = 0;
const db = createServer(async (q, r) => {
  const u = new URL(q.url!, "http://x");
  const t = (tables[u.pathname.split("/").pop()!] ??= []);
  const hit = t.filter((x) => [...u.searchParams].every(([k, v]) => !v.startsWith("eq.") || k === "active" || String(at(x, k)) === v.slice(3)));
  const body = await new Response(q as never).text();
  let out: Row[] = hit;
  if (q.method === "POST") t.push((out = [{ id: `row${++n}`, created_at: new Date().toISOString(), ...JSON.parse(body) }])[0]);
  if (q.method === "PATCH") hit.forEach((x) => Object.assign(x, JSON.parse(body)));
  if (q.method === "DELETE") tables[u.pathname.split("/").pop()!] = t.filter((x) => !hit.includes(x));
  r.setHeader("content-type", "application/json").end(JSON.stringify(out));
});

const person = (email: string, meta: object, org = "moncafe") => tables.mc_connections.push({ id: email, org, piece: "workspace-person", name: email, secret: "", meta: { name: email.split("@")[0], ...meta }, created_at: "2026-01-01T00:00:00Z" });
const saved = (email: string) => tables.mc_connections.find((x) => x.name === email && x.piece === "workspace-person")?.meta as { role: string; admin?: boolean; outlets?: string[] } | undefined;

async function main() {
  await new Promise<void>((ok) => db.listen(0, "127.0.0.1", ok));
  Object.assign(process.env, { SUPABASE_URL: `http://127.0.0.1:${(db.address() as AddressInfo).port}`, SUPABASE_SERVICE_ROLE_KEY: "test", DEMO_USERS: "boss@x.test:pw", GATE_SECRET: "test-only", APP_URL: "http://localhost:1" });
  for (const k of ["RESEND_API_KEY", "AI_API_KEY", "MOBILE_PASSCODE"]) delete process.env[k];
  const { makeSession } = await import("../src/lib/gate");
  const { forgetPeople } = await import("../src/lib/moncafe/server/people");
  const { NextRequest } = await import("next/server");
  const { default: proxy } = await import("../src/proxy.api");
  const people = await import("../src/app/api/moncafe/people/route.api");
  const one = await import("../src/app/api/moncafe/people/[id]/route.api");
  const invite = await import("../src/app/api/moncafe/invites/[id]/route.api");
  const me = await import("../src/app/api/moncafe/me/route.api");
  const conns = await import("../src/app/api/moncafe/connections/route.api");
  const flows = await import("../src/app/api/moncafe/flows/route.api");

  person("owner2@x.test", { role: "owner" });
  person("adminmgr@x.test", { role: "manager", admin: true });
  person("mgr@x.test", { role: "manager", outlets: ["Hyde Park"] });
  person("staff@x.test", { role: "staff", admin: true, outlets: ["Hyde Park"] }); // admin: saved by mistake, must not count
  person("oldadmin@x.test", { role: "admin" });
  person("oldeditor@x.test", { role: "editor" });
  person("oldviewer@x.test", { role: "viewer" });
  person("cust@other.test", { role: "admin" }, "other-1");

  const req = async (who: string, method = "GET", body?: unknown, path = "/api/x") =>
    new NextRequest(`http://localhost${path}`, { method, headers: { host: "localhost", cookie: `kf_gate=${encodeURIComponent(await makeSession(who))}`, "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
  const patch = async (who: string, id: string, body: unknown) => (await one.PATCH(await req(who, "PATCH", body), ctx(id))).status;
  const add = async (who: string, body: unknown) => (await people.POST(await req(who, "POST", body))).status;

  // Who they are, old roles included.
  const is = async (who: string) => { const m = (await (await me.GET(await req(who))).json()) as { role: string; admin: boolean }; return `${m.role} ${m.admin}`; };
  assert.deepEqual(await Promise.all(["boss", "owner2", "adminmgr", "mgr", "staff", "oldadmin", "oldeditor", "oldviewer"].map((x) => is(`${x}@x.test`))), ["owner true", "owner true", "manager true", "manager false", "staff false", "owner true", "manager false", "viewer false"]);

  // Staff: refused by every route that knows who is asking, but the ones meant for them.
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${d}/${f.name}`) : f.name === "route.api.ts" ? [`${d}/${f.name}`] : []));
  const open = new Set(["me", "staff-ask"]);
  let tried = 0;
  for (const f of files("src/app/api")) {
    if (!/\b(team)?[hH]andler\(/.test(readFileSync(f, "utf8"))) continue;
    const mod = (await import(`../${f}`)) as Record<string, (r: Request, c: unknown) => Promise<Response>>;
    for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) => mod[m])) {
      if (open.has(f.split("/").at(-2)!)) continue;
      const res = await mod[m](await req("staff@x.test", m, m === "GET" ? undefined : {}), { params: Promise.resolve({ id: "x", skill: "x", orgId: "x" }) });
      assert.equal(res.status, 403, `staff ${m} ${f}: ${res.status}`);
      tried++;
    }
  }
  const { toolsFor } = await import("../src/lib/moncafe/server/claude/tools");
  assert.equal(toolsFor({ role: "staff", admin: false } as never).length, 0);

  // Pages: staff get the phone app alone; the rest are as before.
  const page = async (who: string, path: string) => (await proxy(await req(who, "GET", undefined, path))).headers.get("location")?.replace("http://localhost", "") ?? "open";
  // A manager on a phone starts in the phone app, unless they asked for the full workspace. On a computer, and for owners, nothing changes.
  const onPhone = async (who: string, path: string, full = false) => {
    const r = await req(who, "GET", undefined, path);
    r.headers.set("user-agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148");
    if (full) r.cookies.set("kf_full", "1");
    return (await proxy(r)).headers.get("location")?.replace("http://localhost", "") ?? "open";
  };
  assert.deepEqual([await onPhone("mgr@x.test", "/"), await onPhone("mgr@x.test", "/", true), await onPhone("mgr@x.test", "/agents"), await onPhone("owner2@x.test", "/"), await page("mgr@x.test", "/")], ["/mobile", "open", "open", "open", "open"]);
  for (const p of ["/", "/settings", "/mobile/ask", "/connect", "/admin", "/agents"]) assert.equal(await page("staff@x.test", p), "/mobile", p);
  assert.equal(await page("staff@x.test", "/mobile"), "open");
  assert.equal(await page("mgr@x.test", "/"), "open");
  assert.equal(await page("boss@x.test", "/admin"), "open");
  assert.equal(await page("cust@other.test", "/mobile"), "/");
  // A customer has the same workspace, on their own restaurant.
  for (const p of ["/", "/home", "/agents", "/dashboards", "/pnl", "/restaurant", "/integrations", "/settings", "/welcome"]) assert.equal(await page("cust@other.test", p), "open", p);
  for (const p of ["/admin", "/mvp", "/mvp2", "/inbox"]) assert.equal(await page("cust@other.test", p), "/", p);
  // The old mock login takes any email, so nobody reaches it here.
  for (const w of ["cust@other.test", "boss@x.test", "nobody@x.test"]) assert.equal(await page(w, "/login"), "/access", w);
  assert.equal(await page("cust@other.test", "/mvp/overview"), "/");
  assert.equal(await page("cust@other.test", "/overview"), "/dashboards");
  assert.equal(await page("cust@other.test", "/workflows/open?id=abc&tab=runs"), "/agent?id=flow%3Aabc&tab=runs");
  const own = async (who: string) => /kf_own=([^;]*)/.exec((await proxy(await req(who, "GET", undefined, "/home"))).headers.get("set-cookie") ?? "")?.[1] ?? "";
  assert.match(decodeURIComponent(await own("cust@other.test")), /"id"/);
  assert.equal(await own("mgr@x.test"), "");
  // Signing in and out say it too: a page the browser already has is answered "unchanged", without the proxy's cookie.
  const { signedIn, signedOut } = await import("@/lib/moncafe/server/session");
  const said = (h: Headers) => h.getSetCookie().map((c) => decodeURIComponent(c));
  assert.match(said(signedIn("s", { id: "o1", name: "Taco; Pros" }))[1], /^kf_own=\{"id":"o1","name":"Taco; Pros"\}; Path=\/; SameSite=Lax; Max-Age=604800$/);
  assert.match(said(signedIn("s", { id: "moncafe", name: "Mon' Cafe" }))[1], /^kf_own=; .*Max-Age=0$/);
  assert.ok(said(signedOut()).every((c) => /Max-Age=0/.test(c)));

  // Reading and changing.
  assert.equal((await flows.GET(await req("oldviewer@x.test"))).status, 200);
  assert.equal((await flows.POST(await req("oldviewer@x.test", "POST", {}))).status, 403);
  assert.notEqual((await flows.POST(await req("mgr@x.test", "POST", {}))).status, 403);
  assert.equal((await conns.POST(await req("mgr@x.test", "POST", {}))).status, 403);
  assert.notEqual((await conns.POST(await req("adminmgr@x.test", "POST", {}))).status, 403);

  // Access: a manager without admin can't; a manager with it can, but never touches an owner or makes one.
  const nora = { name: "Nora", email: "nora@x.test", role: "staff", outlets: ["Hyde Park"] };
  assert.equal(await add("mgr@x.test", nora), 403);
  assert.equal(await patch("mgr@x.test", "oldviewer@x.test", { role: "manager" }), 403);
  assert.equal(await patch("adminmgr@x.test", "adminmgr@x.test", { role: "owner" }), 400);
  assert.equal(await patch("adminmgr@x.test", "mgr@x.test", { role: "owner" }), 400);
  assert.equal(await add("adminmgr@x.test", { name: "A", email: "a@x.test", role: "owner" }), 400);
  for (const o of ["owner2@x.test", "oldadmin@x.test"]) {
    assert.equal(await patch("adminmgr@x.test", o, { role: "staff", outlets: ["Hyde Park"] }), 403);
    assert.equal(await patch("adminmgr@x.test", o, { reset: true }), 403);
    assert.equal((await one.DELETE(await req("adminmgr@x.test", "DELETE"), ctx(o))).status, 403);
  }
  assert.equal(await add("boss@x.test", { name: "New Owner", email: "newowner@x.test", role: "owner" }), 200);
  const open1 = tables.mc_connections.find((x) => x.name === "newowner@x.test")!;
  assert.equal((await invite.DELETE(await req("adminmgr@x.test", "DELETE"), ctx(open1.id))).status, 403);
  assert.equal((await invite.POST(await req("adminmgr@x.test", "POST"), ctx(open1.id))).status, 403);
  assert.equal(await add("adminmgr@x.test", { ...nora, email: "NewOwner@x.test " }), 403);

  // Staff can't be made an admin, whatever is sent, and need an outlet that exists.
  assert.equal(await patch("adminmgr@x.test", "oldviewer@x.test", { role: "staff", admin: true, outlets: ["Hyde Park"] }), 200);
  assert.deepEqual([saved("oldviewer@x.test")!.role, saved("oldviewer@x.test")!.admin], ["staff", false]);
  assert.equal(await is("oldviewer@x.test"), "staff false");
  assert.equal(await patch("adminmgr@x.test", "mgr@x.test", { role: "staff", outlets: [] }), 400);
  assert.equal(await patch("adminmgr@x.test", "mgr@x.test", { role: "manager", outlets: ["Nowhere"] }), 400);
  assert.equal(await patch("adminmgr@x.test", "mgr@x.test", { role: "viewer" }), 400);
  assert.equal(await patch("boss@x.test", "owner2@x.test", { role: "manager", admin: true, outlets: [] }), 200);
  assert.equal(await is("owner2@x.test"), "manager true");

  // An invite gives the access that was chosen.
  const { redeem } = await import("../src/lib/moncafe/server/links");
  const sent = (await (await people.POST(await req("adminmgr@x.test", "POST", nora))).json()) as { link: string };
  await redeem(await req("nora@x.test"), sent.link.split("#")[1], { password: "a-long-password" });
  forgetPeople();
  assert.deepEqual([saved("nora@x.test")!.role, saved("nora@x.test")!.admin, saved("nora@x.test")!.outlets], ["staff", false, ["Hyde Park"]]);

  // Another restaurant's owner can't have staff yet, or touch Mon' Cafe's people.
  assert.equal(await add("cust@other.test", { ...nora, email: "s@other.test", outlets: [] }), 400);
  assert.equal(await patch("cust@other.test", "mgr@x.test", { reset: true }), 404);
  // Sharing a stock count: staff can, only managers see it, and it updates the numbers it has.
  {
    const stock = await import("../src/app/api/moncafe/stock/route.api");
    const { seal } = await import("../src/lib/moncafe/server/seal");
    const { COUNT_ITEMS } = await import("../src/lib/moncafe/stockList");
    const share = async (who: string, id: string, counts: Record<string, number>, more: object = {}, change = (x: string) => x) => {
      const f = new FormData();
      f.set("state", change(seal("count", { id, outlet: "Hyde Park", person: "Someone", items: COUNT_ITEMS, counts, ...more }, 60_000)));
      const h = (await req(who)).headers;
      return (await stock.POST(new Request("http://localhost/api/moncafe/stock", { method: "POST", headers: { host: "localhost", cookie: h.get("cookie")! }, body: f }))).status;
    };
    type Seen = { outlets: { outlet: string; by: string; counted: number; notes: string[]; items: { key: string; count: number | null; was: number | null }[] }[] };
    const see = async (who: string) => (await (await stock.GET(await req(who))).json()) as Seen;
    const tofu = async () => { const i = (await see("mgr@x.test")).outlets[0].items.find((x) => x.key === "tofu")!; return [i.count, i.was]; };
    assert.equal((await stock.GET(await req("staff@x.test"))).status, 403);
    assert.deepEqual((await see("mgr@x.test")).outlets, []);
    assert.equal(await share("staff@x.test", "a", { tofu: 6 }, { notes: ["Needs cornstarch"] }), 200);
    const [first] = (await see("mgr@x.test")).outlets;
    assert.deepEqual([first.by, first.counted, first.notes], ["staff", 1, ["Needs cornstarch"]]);
    assert.deepEqual(await tofu(), [6, null]);
    await share("staff@x.test", "b", { tofu: 36, cilantro: 3 });
    assert.deepEqual(await tofu(), [36, 6]);
    await share("staff@x.test", "b", { tofu: 35, cilantro: 3 });
    assert.deepEqual(await tofu(), [35, 6], "a correction, not a new count");
    await share("staff@x.test", "c", { cilantro: 2 });
    assert.deepEqual(await tofu(), [35, 6], "left out: keeps its number");
    // Edited on the phone, empty, another outlet, another restaurant.
    assert.equal(await share("staff@x.test", "d", { tofu: 1 }, {}, (x) => `A${x}`), 404);
    assert.equal(await share("staff@x.test", "d", {}), 400);
    assert.equal(await share("staff@x.test", "d", { tofu: 1 }, { outlet: "Elsewhere" }), 403);
    assert.equal(await share("boss@x.test", "e", { tofu: 9 }, { outlet: "Elsewhere" }), 200);
    assert.deepEqual([(await see("mgr@x.test")).outlets.length, (await see("boss@x.test")).outlets.length], [1, 2]);
    assert.equal((await stock.GET(await req("cust@other.test"))).status, 403);

    // Staff see who it went to. Shifts and chats are for managers, and the shifts are only theirs.
    {
      const f = new FormData();
      f.set("state", seal("count", { id: "b", outlet: "Hyde Park", person: "Someone", items: COUNT_ITEMS, counts: { tofu: 35, cilantro: 3 } }, 60_000));
      const r = await stock.POST(new Request("http://localhost/api/moncafe/stock", { method: "POST", headers: { host: "localhost", cookie: (await req("staff@x.test")).headers.get("cookie")! }, body: f }));
      assert.match(((await r.json()) as { to: string }).to, /mgr|your managers/);
      const shifts = await import("../src/app/api/moncafe/manager/shifts/route.api");
      const ask = await import("../src/app/api/moncafe/manager/ask/route.api");
      assert.deepEqual([(await shifts.GET(await req("staff@x.test"))).status, (await shifts.POST(await req("staff@x.test", "POST", { do: "invite", week: "2026-12-21" }))).status, (await ask.POST(await req("staff@x.test", "POST", {}))).status], [403, 403, 403]);
      assert.equal((await shifts.GET(new Request("http://localhost/api/x", { headers: { host: "localhost" } }))).status, 401);
      const v = await shifts.GET(await req("mgr@x.test"));
      assert.deepEqual([v.status, await v.json()], [200, { weeks: [], lates: [], gaps: [], asks: [], canSend: false }]);
      assert.deepEqual([(await shifts.POST(await req("mgr@x.test", "POST", { do: "nope" }))).status, (await shifts.POST(await req("mgr@x.test", "POST", { do: "invite", week: "2026-12-21" }))).status], [400, 409], "no Telegram: nothing is sent");
    }

    // Who is under a manager comes from the outlets: the staff of any of theirs, and nobody else.
    const team = await import("../src/app/api/moncafe/team/route.api");
    const { underText } = await import("../src/lib/moncafe/people");
    person("two@x.test", { role: "staff", outlets: ["71st & Western", "Hyde Park"] });
    person("far@x.test", { role: "staff", outlets: ["71st & Western"] });
    const under = async (who: string) => (await (await team.GET(await req(who))).json()) as { outlets: string[]; staff: { name: string }[] };
    const names = async (who: string) => (await under(who)).staff.map((p) => p.name).filter((x) => ["staff", "two", "far"].includes(x));
    assert.deepEqual([await names("mgr@x.test"), (await under("mgr@x.test")).outlets], [["staff", "two"], ["Hyde Park"]]);
    assert.deepEqual(await names("adminmgr@x.test"), ["far", "staff", "two"], "every outlet");
    assert.ok((await under("adminmgr@x.test")).outlets.length > 1, "every outlet, by name");
    assert.ok(!JSON.stringify(await under("mgr@x.test")).includes("@"), "no emails");
    assert.equal((await team.GET(await req("staff@x.test"))).status, 403);
    assert.deepEqual((await under("cust@other.test")).staff, [], "another restaurant's");
    const at = (role: "manager" | "staff", name: string, ...outlets: string[]) => ({ role, name, admin: false, outlets });
    const all = [at("manager", "Ana", "A", "B"), at("manager", "Ben"), at("staff", "Vi", "B", "C"), at("staff", "Zed", "C")];
    assert.deepEqual(all.map((p) => underText(p, all)), ["Staff: Vi", "Staff: Vi and Zed", "Managers: Ana and Ben", "Manager: Ben"]);

    // Notifications: the outlet's managers hear about a shared count, on the phones they signed up, and nobody else does.
    const alerts = await import("../src/app/api/moncafe/alerts/route.api");
    const { createDecipheriv, createECDH, hkdfSync } = await import("node:crypto");
    const phone = (name: string) => {
      const key = createECDH("prime256v1");
      key.generateKeys();
      const auth = Buffer.alloc(16, name);
      const read = (b: Buffer) => {
        const theirs = b.subarray(21, 86);
        const h = (k: Buffer, salt: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync("sha256", k, salt, info, n));
        const ikm = h(key.computeSecret(theirs), auth, Buffer.concat([Buffer.from("WebPush: info\0"), key.getPublicKey(), theirs]), 32);
        const d = createDecipheriv("aes-128-gcm", h(ikm, b.subarray(0, 16), Buffer.from("Content-Encoding: aes128gcm\0"), 16), h(ikm, b.subarray(0, 16), Buffer.from("Content-Encoding: nonce\0"), 12));
        d.setAuthTag(b.subarray(-16));
        return JSON.parse(Buffer.concat([d.update(b.subarray(86, -16)), d.final()]).subarray(0, -1).toString()) as { title: string; body: string; stock?: string };
      };
      return { endpoint: `https://web.push.apple.com/${name}`, sub: { endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: key.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } }, read };
    };
    const real = globalThis.fetch;
    let got: { to: string; body: Buffer }[] = [];
    let answer = 201;
    globalThis.fetch = (async (u: string | URL | Request, o?: RequestInit) => {
      if (!String(u).startsWith("https://web.push.apple.com/")) return real(u, o);
      if (answer === 0) throw new Error("no answer");
      got.push({ to: String(u).split("/").pop()!, body: Buffer.from(o!.body as Uint8Array) });
      return new Response(null, { status: answer });
    }) as typeof fetch;
    const signUp = async (who: string, p: ReturnType<typeof phone>) => (await alerts.POST(await req(who, "POST", p.sub))).status;
    const heard = async (who: string, id: string, more: object = {}) => { got = []; assert.equal(await share(who, id, { tofu: 6, cilantro: 1 }, more), 200); return got.map((x) => x.to).sort(); };
    const [a, b, c, d] = ["a", "b", "c", "d"].map(phone);
    person("mgr2@x.test", { role: "manager", outlets: ["Elsewhere"] });
    person("mgr3@x.test", { role: "manager", outlets: [] });
    assert.deepEqual(await Promise.all(["staff@x.test", "boss@x.test", "cust@other.test"].map((w) => signUp(w, d))), [403, 403, 403]);
    for (const [who, p] of [["mgr@x.test", a], ["mgr2@x.test", b], ["mgr3@x.test", c]] as const) assert.equal(await signUp(who, p), 200);
    await signUp("mgr@x.test", a);
    assert.deepEqual(await heard("staff@x.test", "p1"), ["a", "c"], "that outlet's managers, once each");
    const text = a.read(got.find((x) => x.to === "a")!.body);
    assert.deepEqual([text.title, text.stock], ["staff counted Hyde Park", "Hyde Park"]);
    assert.match(text.body, /^2 of 11 items\. Low: .*tofu/);
    assert.deepEqual(await heard("boss@x.test", "p2", { outlet: "Elsewhere" }), ["b", "c"]);
    assert.deepEqual(await heard("mgr@x.test", "p3"), ["c"], "not whoever shared it");
    // Someone else signs in on the phone, signs out, loses their role, or turned them off on the phone.
    assert.equal(await signUp("mgr2@x.test", a), 200);
    assert.deepEqual(await heard("staff@x.test", "p4"), ["c"]);
    await signUp("mgr@x.test", a);
    assert.equal((await alerts.DELETE(await req("mgr@x.test", "DELETE", { endpoint: a.endpoint }))).status, 200);
    assert.deepEqual(await heard("staff@x.test", "p5"), ["c"]);
    await signUp("mgr@x.test", a);
    saved("mgr3@x.test")!.role = "staff";
    forgetPeople();
    assert.deepEqual(await heard("staff@x.test", "p6"), ["a"]);
    const warn = console.warn;
    console.warn = () => {};
    answer = 0;
    assert.deepEqual(await heard("staff@x.test", "p7"), [], "sharing works when the push service doesn't");
    console.warn = warn;
    answer = 410;
    await heard("staff@x.test", "p8");
    answer = 201;
    assert.deepEqual(await heard("staff@x.test", "p9"), [], "a phone that's gone is forgotten");
    await signUp("mgr@x.test", a);
    got = [];
    assert.deepEqual(await (await alerts.POST(await req("mgr@x.test", "POST", { test: true }))).json(), { sent: 1 });
    assert.equal(a.read(got[0].body).title, "Alerts are on");
    assert.equal((await alerts.POST(await req("mgr@x.test", "POST", { endpoint: "https://127.0.0.1/x", keys: a.sub.keys }))).status, 400);
    const { NOT_PRIVATE } = await import("../src/lib/moncafe/server/people");
    assert.match(NOT_PRIVATE, /alert-phone/);
    globalThis.fetch = real;
  }
  console.log(`✓ roles (${tried} routes refuse staff)`);
}
main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));

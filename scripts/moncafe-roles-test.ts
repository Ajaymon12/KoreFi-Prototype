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
  assert.equal(await page("cust@other.test", "/mobile"), "/welcome");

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
  }
  console.log(`✓ roles (${tried} routes refuse staff)`);
}
main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));

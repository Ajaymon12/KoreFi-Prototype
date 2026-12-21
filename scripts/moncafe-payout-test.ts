// The Payout reconciliation agent end to end, against an in-memory Supabase and a fake WhatsApp: nothing is saved or
// sent. With --chat it also asks the KoreFi chat the demo question (uses the AI_ settings).
//   npx tsx --env-file=.env.local scripts/moncafe-payout-test.ts [--chat]
process.env.SUPABASE_URL = "http://fake-supabase";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
process.env.TWILIO_ACCOUNT_SID = "ACfake";
process.env.TWILIO_AUTH_TOKEN = "fake";
process.env.TWILIO_WHATSAPP_FROM = "whatsapp:+10000000000";
for (const k of Object.keys(process.env)) if (k.startsWith("SENDBLUE_")) delete process.env[k];

const tables: Record<string, Record<string, unknown>[]> = {};
const sent: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } });
  if (url.hostname === "fake-supabase") {
    const rows = (tables[url.pathname.split("/").pop()!] ??= []);
    const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || !(k in r) || String(r[k]) === v.slice(3)));
    if (init?.method === "POST") {
      const r = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...JSON.parse(String(init.body)) };
      rows.push(r);
      return json([r]);
    }
    if (init?.method === "PATCH") return json(hit.map((r) => Object.assign(r, JSON.parse(String(init.body)))));
    return json(hit);
  }
  if (url.hostname.endsWith("twilio.com")) {
    sent.push(new URLSearchParams(String(init?.body)).get("Body") ?? "");
    return json({ sid: "SMfake", status: "queued" });
  }
  if (process.env.AI_BASE_URL && url.hostname === new URL(process.env.AI_BASE_URL).hostname) return real(input, init);
  throw new Error(`Blocked in the test: ${url.hostname}`);
}) as typeof fetch;

let failed = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? "✓" : "✗"} ${name}${pass ? "" : `  got ${JSON.stringify(got)}`}`);
  if (!pass) failed++;
};

async function main() {
  const { weekOrders, matchOrders, payoutCheck, ordersToCheck, orderRows } = await import("../src/lib/moncafe/server/payouts");
  const { skillFlow } = await import("../src/lib/moncafe/server/agents");
  const { runFlow } = await import("../src/lib/moncafe/server/engine");
  const { emptyWhatsApp } = await import("../src/lib/moncafe/server/whatsapp");
  const { TEMPLATES, fromSteps } = await import("../src/lib/moncafe/pieces");
  const XLSX = await import("xlsx");
  const { withOrg } = await import("../src/lib/moncafe/server/org");

  // Sample payouts are the demo's alone.
  const refused = (fn: () => unknown) => {
    try {
      withOrg({ id: "other", name: "Other" }, fn);
      return false;
    } catch {
      return true;
    }
  };
  ok("another restaurant gets no sample payouts", [() => weekOrders(), () => payoutCheck(), () => ordersToCheck(), () => orderRows("2026-12-07")].every(refused));

  // Every week for a year finds the same planted problems, and nothing else.
  for (let i = 0, bad = 0; i < 52; i++) {
    const now = new Date(Date.UTC(2026, 0, 8 + i * 7, 17));
    const r = payoutCheck(now);
    const kinds = r.problems.map((p) => `${p.kind}:${p.orders}`).join();
    const t = r.totals;
    const adds = Math.abs(t.sales - t.commission - t.promotions - t.ads - t.errorCharges - t.paid) < 0.01;
    const n = (s: string) => Number(s.replace(/[$,]/g, ""));
    const shown = n(r.fmt.sales) - n(r.fmt.commission) - n(r.fmt.promotions) - n(r.fmt.ads) - n(r.fmt.errorCharges) === n(r.fmt.paid);
    if (!/^ghost:1,closed:1,offline:\d+$/.test(kinds) || !adds || !shown) {
      bad++;
      console.log("  week", r.label, kinds, { adds, shown });
    }
    if (i === 51) ok("52 weeks: same three problems, and the money adds up", !bad, bad);
  }

  // The matcher on its own: a clean week, then one problem of each kind.
  const w = weekOrders();
  const bare = w.apps.filter((o) => !o.cancelled).slice(0, 400);
  const mirror = bare.map((o) => ({ id: o.id, app: o.app, outlet: o.outlet, date: o.date, minute: o.minute, sales: o.sales, status: "completed" as const }));
  const kinds = (apps: typeof bare, pos: typeof mirror) => matchOrders({ apps, pos, hours: [] }).problems.map((p) => p.kind).join();
  ok("clean week: nothing raised", kinds(bare, mirror) === "", kinds(bare, mirror));
  ok("one order missing", kinds(bare, mirror.slice(1)) === "missing");
  ok("different amounts", kinds(bare, mirror.map((o, i) => (i ? o : { ...o, sales: o.sales + 100 }))) === "amount");
  ok("delivered but unpaid", kinds(bare.map((o, i) => (i ? o : { ...o, paid: 0 })), mirror) === "unpaid");
  ok("only in the POS", kinds(bare.slice(1), mirror) === "pos_only");

  // The whole flow, WhatsApp included.
  const flow = (await skillFlow("payouts"))!;
  ok("created as a draft, switched off", flow.enabled === false && !flow.state?.published);
  const wa = { ...emptyWhatsApp(), ids: [13125550183], manager: 13125550183 };
  (tables.mc_connections ??= []).push({ id: "store", org: "moncafe", piece: "schedule-invites", name: "x", secret: "", meta: { wa }, created_at: "" });
  const run = await runFlow(flow, "manual");
  ok("run succeeded", run.status === "succeeded", run.steps?.map((s) => [s.name, s.status, s.error]));
  ok("one WhatsApp message", sent.length === 1, sent.length);
  console.log(`\n${sent[0]}\n`);
  ok("nothing left unfilled", !/undefined|\{\{|<b>/.test(sent[0] ?? "{{"));
  ok("run stays small", JSON.stringify(run).length < 20_000, JSON.stringify(run).length);

  // An unpublished copy of the old three-step summary becomes the new flow; a changed one is left alone.
  const old = (text: string) => fromSteps([TEMPLATES.find((t) => t.id === "payouts")!.steps[0], { name: "step_1", displayName: "x", piece: "ai", op: "agent", input: { instructions: text } }, { name: "step_2", displayName: "y", piece: "telegram-bot", op: "send_text_message", input: { text: "{{step_1['text']}}" } }]);
  const row = tables.mc_flows.find((f) => f.id === flow.id)!;
  row.definition = old("Reconcile last week's delivery-app money: …");
  ok("old draft upgraded", JSON.stringify((await skillFlow("payouts"))!.definition).includes("match_orders"));
  row.definition = old("My own words");
  ok("the owner's own draft kept", JSON.stringify((await skillFlow("payouts"))!.definition).includes("My own words"));

  const f = ordersToCheck()!;
  const rows = XLSX.utils.sheet_to_json(Object.values(XLSX.read(f.bytes).Sheets)[0]);
  ok(`${f.name} has that many rows`, f.name.startsWith(`${rows.length} `), rows.length);

  // The dashboard's grid: the same orders as the check, for that week and for older ones.
  let off = 0;
  for (let i = 0; i < 52; i++) {
    const c = payoutCheck(new Date(Date.UTC(2026, 0, 8 + i * 7, 17)));
    const want = c.problems.flatMap((p) => p.orderIds).sort().join();
    if (orderRows(c.week).map((o) => o.id).sort().join() !== want) off++;
  }
  ok("grid rows match the check, 52 weeks", !off, off);
  const grid = orderRows(payoutCheck().week);
  ok("not in the POS: no figure, not $0", grid.filter((o) => o.kind === "offline").every((o) => o.posSales === null && (o.paid ?? 0) > 0));
  ok("app paid nothing: a real 0", grid.filter((o) => o.kind === "ghost").every((o) => o.paid === 0 && o.posSales === 18.5));

  // The grid's Excel file: real dates and money, text left as text, blanks left empty.
  const { xlsx } = await import("../src/lib/xlsx");
  const blob = xlsx("Orders", ["ID", "Date", "Paid"], [["007", "2026-12-12", 38.4], ["=1+1", "2026-12-13", null]], [], { types: [undefined, "date", "money"], filter: true });
  const sheet = Object.values(XLSX.read(new Uint8Array(await blob.arrayBuffer()), { cellNF: true, cellFormula: true }).Sheets)[0];
  ok("excel: text", sheet.A2.v === "007" && sheet.A3.t === "s" && !sheet.A3.f, [sheet.A2, sheet.A3]);
  ok("excel: date", sheet.B2.t === "n" && sheet.B2.w === "Dec 12, 2026", sheet.B2);
  ok("excel: money, blank, filters", sheet.C2.v === 38.4 && sheet.C2.w === "$38.40" && !sheet.C3 && sheet["!autofilter"]?.ref === "A1:C3", [sheet.C2, sheet.C3, sheet["!autofilter"]]);

  if (process.argv.includes("--chat")) {
    const { chatAgent } = await import("../src/lib/moncafe/server/agent");
    for (const q of ["Why is Toast $61 lower than DoorDash at Hyde Park?", "Where did my delivery money go last week?", "Did the payouts reach my bank?"]) {
      const r = await chatAgent(q);
      console.log(`\nQ: ${q}\nA: ${r.text}\n   tools: ${r.tools.map((t) => t.tool).join()} · unverified: ${r.numbers.unverified.join() || "none"}`);
    }
  }
  console.log(failed ? `\n${failed} failed` : "\nAll passed");
  process.exit(failed ? 1 : 0);
}
import("../src/lib/moncafe/server/org").then(({ withOrg, DEMO_ORG }) => withOrg(DEMO_ORG, main)).catch((e) => { console.error(e); process.exit(1); });

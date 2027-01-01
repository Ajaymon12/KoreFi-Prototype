import { readFile as readFile_ } from "node:fs/promises";
import { demoDataOnly } from "@/lib/moncafe/server/org";
import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { fileAsked, readStore, receiveFile } from "@/lib/moncafe/server/invites";
import { FileError, isFileKind, readFile, sheetLinkIn, toCsv } from "@/lib/moncafe/server/files";
import { suppliersOf } from "@/lib/moncafe/server/ordering";
import { getKnowledge } from "@/lib/moncafe/server/knowledge";
import { mondayOf } from "@/lib/moncafe/server/schedule";
import { localDay } from "@/lib/moncafe/server/phrases";
import { timeText, ROLES } from "@/lib/moncafe/knowledge";

export const dynamic = "force-dynamic";

const MAX = 5 * 1024 * 1024;

/**
 * The Auto ordering agent's files (server/files). GET ?sample=shifts|order-list|staff: a CSV to try it with (this
 * week's shifts from the KoreFi schedule; the order list in My restaurant; the staff list). GET ?kind=…: the file kept for it. GET: what's asked for.
 */
export const GET = handler(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const sample = q.get("sample");
  if (sample === "staff") {
    demoDataOnly("a sample staff list");
    // The staff list the Schedule agent reads (exports/moncafe), with everyone's availability and phone.
    const csv = await readFile_("exports/moncafe/moncafe-staff.csv", "utf8").catch(() => null);
    if (!csv) return Response.json({ error: "The sample staff list is missing." }, { status: 404 });
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="moncafe-staff-sample.csv"' } });
  }
  if (sample === "shifts" || sample === "order-list") {
    let rows: Record<string, string>[];
    if (sample === "shifts") {
      const store = await readStore();
      const week = store.weeks[mondayOf(localDay(new Date()))];
      if (!week) return Response.json({ error: "There's no schedule for this week to make a sample from. Run the Schedule agent first." }, { status: 404 });
      rows = week.shifts.filter((s) => s.person && s.status !== "out").map((s) => ({ Date: s.date, Outlet: s.outlet, Name: s.person!, Role: ROLES[s.role as keyof typeof ROLES] ?? s.role, Start: timeText(s.start), End: timeText(s.end) }));
    } else {
      const k = await getKnowledge();
      const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      rows = suppliersOf(k).flatMap((s) => s.items.map((i) => ({ Supplier: s.name, Item: i.item, "Usual amount": String(i.qty), Unit: i.unit, "Order days": s.days ? s.days.map((d) => DAY[d]).join(" ") : "Every day" })));
    }
    return new Response(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="moncafe-${sample}-sample.csv"` } });
  }
  const kind = q.get("kind");
  if (isFileKind(kind)) {
    const f = await readFile(kind);
    return Response.json(f ? { name: f.name, from: f.from, at: f.at, rows: f.rows.length, sheet: !!f.sheetUrl } : null);
  }
  return Response.json({ asked: (await fileAsked()) ?? null });
});

/** A file (multipart: file, kind) or a Google Sheet link (JSON: sheetUrl, kind). `kind` left out: what the agent asked for. */
export const POST = handler(async (req: Request) => {
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    const kind = form.get("kind");
    if (!(file instanceof File)) throw new FileError("Add a file.");
    if (file.size > MAX) throw new FileError("That file is over 5 MB.");
    const got = await receiveFile({ kind: isFileKind(kind) ? kind : undefined, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), from: "chat" });
    await record(req, { action: "restaurant", text: `Sent ${file.name}`, detail: got.summary });
    return Response.json(got);
  }
  const body = (await req.json().catch(() => ({}))) as { sheetUrl?: string; kind?: string };
  const url = sheetLinkIn(body.sheetUrl ?? "");
  if (!url) throw new FileError("Paste a Google Sheet link (docs.google.com/spreadsheets/…).");
  const got = await receiveFile({ kind: isFileKind(body.kind) ? body.kind : undefined, name: "Google Sheet", sheetUrl: url, from: "chat" });
  await record(req, { action: "restaurant", text: `Sent a Google Sheet`, detail: got.summary });
  return Response.json(got);
});

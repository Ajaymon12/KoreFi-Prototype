import { handler } from "@/lib/moncafe/server/http";
import { FileError } from "@/lib/moncafe/server/files";
import { record } from "@/lib/moncafe/server/people";
import { clearSales, salesSummary, takeSales } from "@/lib/moncafe/server/sales";
import { salesTemplate } from "@/lib/moncafe/server/salesFile";

export const dynamic = "force-dynamic";

/** Vercel takes 4.5 MB at most. */
const MAX = 4 * 1024 * 1024;

/** What's been uploaded so far (null: nothing). ?template: the Excel file to fill in. */
export const GET = handler(async (req: Request) => {
  if (!new URL(req.url).searchParams.has("template")) return Response.json(await salesSummary());
  return new Response(salesTemplate(), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="korefi-sales-template.xlsx"' } });
});

/** A sales file (multipart: file). Says what's in it; with save=yes it's kept as well. */
export const POST = handler(async (req: Request) => {
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 10_000) throw new FileError("That file is over 4 MB. Split it into shorter date ranges.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new FileError("Add a file.");
  if (file.size > MAX) throw new FileError("That file is over 4 MB. Split it into shorter date ranges.");
  const save = form!.get("save") === "yes";
  const got = await takeSales(new Uint8Array(await file.arrayBuffer()), file.name, save);
  if (save && got.summary) await record(req, { action: "restaurant", text: "Uploaded sales", detail: `${file.name}: ${got.summary.days} days, ${got.summary.from} to ${got.summary.to}` });
  return Response.json(got);
});

export const DELETE = handler(async (req: Request) => {
  await clearSales();
  await record(req, { action: "restaurant", text: "Removed all uploaded sales" });
  return new Response(null, { status: 204 });
}, "admin");

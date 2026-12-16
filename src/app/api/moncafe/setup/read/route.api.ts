import { handler } from "@/lib/moncafe/server/http";
import { isDemoOrg, NoDataError } from "@/lib/moncafe/server/org";
import { readSource } from "@/lib/moncafe/server/setupRead";
import { SetupError } from "@/lib/moncafe/server/setupError";
import { FILE_BYTES_MAX } from "@/lib/moncafe/setup";

export const dynamic = "force-dynamic";
/** Opening a few pages and reading them takes a while. */
export const maxDuration = 60;

/** What one source says about the restaurant: a form with a `website` or a `file`. Saves nothing. */
export const POST = handler(async (req: Request) => {
  if (isDemoOrg()) throw new NoDataError("Mon' Cafe is the demo and is already set up.");
  const big = "This file is over 4 MB. Split it, or save a smaller copy.";
  if (Number(req.headers.get("content-length") ?? 0) > FILE_BYTES_MAX + 10_000) throw new SetupError(big);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (file instanceof File) {
    if (!file.size) throw new SetupError("This file is empty.");
    if (file.size > FILE_BYTES_MAX) throw new SetupError(big);
    return Response.json(await readSource({ bytes: new Uint8Array(await file.arrayBuffer()), name: file.name }));
  }
  const website = String(form?.get("website") ?? "").trim().slice(0, 500);
  if (!website) throw new SetupError("Add your website or a file.");
  return Response.json(await readSource({ website }));
});

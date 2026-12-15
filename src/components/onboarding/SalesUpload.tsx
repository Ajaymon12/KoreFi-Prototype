"use client";
// Uploading sales: get the template, choose a file, see what KoreFi read, then save it. Nothing is kept until Save.
// Server: api/moncafe/sales.
import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { mc, useMc } from "@/lib/moncafe/client";
import type { AccessRole } from "@/lib/moncafe/people";
import type { SalesPreview, SalesSummary } from "@/lib/moncafe/sales";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const box = "rounded-medium border border-(--color-border-default)";

export function SalesUpload({ role }: { role: AccessRole }) {
  const saved = useMc(() => mc.sales());
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; preview: SalesPreview } | null>(null);
  const [busy, setBusy] = useState<"" | "reading" | "saving" | "removing">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState(false);

  const run = async (kind: "reading" | "saving" | "removing", fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError("");
    setDone("");
    await fn().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    setBusy("");
  };
  const read = (file: File | undefined) => {
    if (!file) return;
    setPicked(null);
    void run("reading", async () => setPicked({ file, preview: await mc.sendSales(file, false) }));
  };
  const save = () =>
    void run("saving", async () => {
      const { summary } = await mc.sendSales(picked!.file, true);
      setPicked(null);
      setDone(`Saved ${count(summary!.days, "day")} of sales.`);
      saved.reload();
    });

  if (saved.error) return <p role="alert" className="text-body-md text-(--color-text-danger)">{saved.error.message}</p>;
  if (saved.loading && !saved.data) return <p className="text-body-md text-(--color-text-secondary)">Loading…</p>;
  const p = picked?.preview;
  return (
    <div className="flex flex-col gap-4">
      {saved.data && !picked && (
        <div className={cn(box, "p-4")}>
          <p className="mb-3 text-body-md font-medium text-(--color-text-primary)">Your sales so far</p>
          <Summary s={saved.data} />
        </div>
      )}
      <p role="status" className={done ? "text-body-md text-(--color-text-primary)" : "sr-only"}>{done}</p>

      {role === "viewer" ? (
        !saved.data && <p className="text-body-md text-(--color-text-secondary)">No sales uploaded yet. Someone with editor or admin access can add them.</p>
      ) : p ? (
        <div className={cn(box, "p-4")}>
          <p className="mb-3 flex items-center gap-2 text-body-md font-medium text-(--color-text-primary)">
            <FileSpreadsheet aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 break-all">{picked.file.name}</span>
          </p>
          {p.summary ? <Summary s={p.summary} /> : <p className="text-body-md text-(--color-text-secondary)">KoreFi found no sales it could read in this file.</p>}
          {(p.replaces > 0 || p.notes.length > 0) && (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-body-sm text-(--color-text-secondary)">
              {p.replaces > 0 && <li>{`${count(p.replaces, "line")} for a day, outlet and channel you already uploaded will be replaced, not added twice.`}</li>}
              {p.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {p.problemCount > 0 && (
            <div className="mt-4">
              <p className="text-body-md font-medium text-(--color-text-danger)">{`${count(p.problemCount, "row")} can't be read and won't be saved`}</p>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-body-sm text-(--color-text-secondary)">
                {p.problems.map((x) => (
                  <li key={x.row}>{`Row ${x.row}: ${x.text}`}</li>
                ))}
                {p.problemCount > p.problems.length && <li>{`And ${p.problemCount - p.problems.length} more`}</li>}
              </ul>
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button size="small" disabled={!!busy} onClick={() => setPicked(null)}>{p.summary ? "Cancel" : "Choose another file"}</Button>
            {p.summary && (
              <Button size="small" type="primary" disabled={!!busy} onClick={save}>
                {busy === "saving" ? "Saving…" : p.problemCount ? `Save the other ${count(p.read, "row")}` : "Save sales"}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div
            onDragOver={(e) => (e.preventDefault(), setOver(true))}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              read(e.dataTransfer.files[0]);
            }}
            className={cn("flex flex-col items-center gap-3 rounded-medium border border-dashed px-4 py-7 text-center", over ? "border-(--color-primary) bg-(--color-primary)/8" : "border-(--color-border-darker)")}
          >
            <p className="text-body-md text-(--color-text-secondary)">Drop an Excel or CSV file here, or</p>
            <Button size="small" type="primary" disabled={!!busy} iconLeft={<Upload aria-hidden />} onClick={() => input.current?.click()}>
              {busy === "reading" ? "Reading…" : "Choose a file"}
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              aria-label="Sales file"
              accept=".xlsx,.xls,.xlsm,.csv"
              onChange={(e) => {
                read(e.target.files?.[0]);
                e.target.value = ""; // so the same file can be chosen again once it's fixed
              }}
            />
          </div>
          <a href="/api/moncafe/sales?template" download className="flex items-center gap-1.5 self-start text-body-md text-(--color-text-clickable) hover:underline">
            <Download aria-hidden className="size-4" />
            Download the Excel template
          </a>
          {saved.data &&
            role === "admin" &&
            (removing ? (
              <div className="flex flex-wrap items-center gap-2 text-body-md text-(--color-text-primary)">
                <span className="mr-auto">Remove all uploaded sales? This can&apos;t be undone.</span>
                <Button size="tiny" onClick={() => setRemoving(false)}>Keep them</Button>
                <Button
                  size="tiny"
                  type="danger"
                  disabled={!!busy}
                  onClick={() =>
                    void run("removing", async () => {
                      await mc.clearSales();
                      setRemoving(false);
                      setDone("Uploaded sales removed.");
                      saved.reload();
                    })
                  }
                >
                  Remove all
                </Button>
              </div>
            ) : (
              <button type="button" onClick={() => setRemoving(true)} className="self-start text-body-md text-(--color-text-secondary) hover:underline">Remove uploaded sales</button>
            ))}
        </>
      )}
      {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
    </div>
  );
}

function Summary({ s }: { s: SalesSummary }) {
  const t = s.totals;
  const items: [string, React.ReactNode][] = [
    ["Dates", `${s.from === s.to ? day(s.from) : `${day(s.from)} to ${day(s.to)}`} (${count(s.days, "day")})`],
    ["Gross sales", money(t.gross)],
    ["Discounts and refunds", money(t.discounts + t.refunds)],
    ["Net sales", money(t.gross - t.discounts - t.refunds)],
    ...(t.orders ? [["Orders", t.orders.toLocaleString("en-US")] as [string, React.ReactNode]] : []),
    [s.outlets.length === 1 ? "Outlet" : `${s.outlets.length} outlets`, <Parts key="o" list={s.outlets} />],
    [s.channels.length === 1 ? "Channel" : `${s.channels.length} channels`, <Parts key="c" list={s.channels} />],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-body-md">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-(--color-text-secondary)">{k}</dt>
          <dd className="min-w-0 text-right text-(--color-text-primary) tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const PARTS = 8;
const Parts = ({ list }: { list: { name: string; gross: number; isNew?: boolean }[] }) => (
  <>
    {list.slice(0, PARTS).map((x) => (
      <span key={x.name} className="block break-words">
        {x.name}
        {x.isNew && " (new)"}
        {list.length > 1 && <span className="text-(--color-text-secondary)"> {money(x.gross)}</span>}
      </span>
    ))}
    {list.length > PARTS && <span className="block text-(--color-text-secondary)">and {list.length - PARTS} more</span>}
  </>
);

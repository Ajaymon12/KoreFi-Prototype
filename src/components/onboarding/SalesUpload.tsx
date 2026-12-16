"use client";
// Uploading sales: get the template, choose a file, see what KoreFi read, then save it. Nothing is kept until Save.
// Server: api/moncafe/sales.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { mc, useMc } from "@/lib/moncafe/client";
import type { AccessRole } from "@/lib/moncafe/people";
import type { SalesPreview, SalesSummary } from "@/lib/moncafe/sales";
import { plainInline, plainPrimary, plainSecondary, plainText } from "./PlainPage";

export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const second = cn(plainSecondary, plainInline);
const box = "rounded-medium bg-[#f7f5f3] dark:bg-white/5";

/** `onChange`: the saved sales changed. `children`: what comes after, left out while a file waits to be saved so it can't be
 *  passed over by mistake. */
export function SalesUpload({ role, queue = [], onChange, children }: { /** Files already given, checked one after another. */ queue?: File[]; role: AccessRole; onChange?: () => void; children?: React.ReactNode }) {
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
  const waiting = useRef([...queue]);
  const read = (file: File | undefined) => {
    if (!file) return;
    setPicked(null);
    void run("reading", async () => setPicked({ file, preview: await mc.sendSales(file, false) }));
  };
  const next = () => read(waiting.current.shift());
  const started = useRef(false);
  const open = useEffectEvent(next);
  useEffect(() => {
    if (!started.current) open();
    started.current = true;
  }, []);
  const save = () => {
    let ok = false;
    void run("saving", async () => {
      const { summary } = await mc.sendSales(picked!.file, true);
      setPicked(null);
      setDone(`Saved ${count(summary!.days, "day")} of sales.`);
      saved.reload();
      onChange?.();
      ok = true;
    }).then(() => ok && waiting.current.length > 0 && next());
  };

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
            <button type="button" disabled={!!busy} onClick={() => (setPicked(null), next())} className={second}>{p.summary ? "Cancel" : "Choose another file"}</button>
            {p.summary && (
              <button type="button" disabled={!!busy} onClick={save} className={cn(plainPrimary, plainInline)}>
                {busy === "saving" ? "Saving…" : p.problemCount ? `Save the other ${count(p.read, "row")}` : "Save sales"}
              </button>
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
            className={cn("flex flex-col items-center gap-4 rounded-large border border-dashed px-4 py-8 text-center", over ? "border-(--color-primary) bg-(--color-primary)/8" : "border-black/20 dark:border-white/20")}
          >
            <p className="text-body-md text-(--color-text-secondary)">Drop an Excel or CSV file here, or</p>
            <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className={saved.data ? second : cn(plainPrimary, plainInline)}>
              <Upload aria-hidden className="size-4" />
              {busy === "reading" ? "Reading…" : "Choose a file"}
            </button>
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
          <a href="/api/moncafe/sales?template" download className={cn(plainText, "flex items-center gap-1.5 self-center")}>
            <Download aria-hidden className="size-4" />
            Download the Excel template
          </a>
          {saved.data &&
            role === "admin" &&
            (removing ? (
              <div className="flex flex-wrap items-center gap-2 text-body-md text-(--color-text-primary)">
                <span className="mr-auto">Remove all uploaded sales? This can&apos;t be undone.</span>
                <button type="button" onClick={() => setRemoving(false)} className={second}>Keep them</button>
                <button
                  type="button"
                  className={cn(second, "text-(--color-text-danger) dark:text-(--color-text-danger)")}
                  disabled={!!busy}
                  onClick={() =>
                    void run("removing", async () => {
                      await mc.clearSales();
                      setRemoving(false);
                      setDone("Uploaded sales removed.");
                      saved.reload();
                      onChange?.();
                    })
                  }
                >
                  Remove all
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setRemoving(true)} className={cn(plainText, "self-center")}>Remove uploaded sales</button>
            ))}
        </>
      )}
      {error && <p role="alert" className="text-body-md text-(--color-text-danger)">{error}</p>}
      {!picked && children}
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
    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-4 sm:grid-cols-[auto_1fr] sm:gap-x-6 gap-y-2 text-body-md">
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

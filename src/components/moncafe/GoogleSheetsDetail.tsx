"use client";
// Integrations → Google Sheets, Mon' Cafe only. A real connection, unlike the directory's other (simulated) apps.
// Any number of sheets, each with a name, so every agent can read its own: an agent's "Google Sheets → Get Rows"
// step picks one by name. Sheets must be shared as "Anyone with the link can view"; the server reads each link
// before saving it, so a private or mistyped link is caught right away. Nothing but the link is stored.
import { useState } from "react";
import { ArrowUpRight, ChevronRight, Eye, EyeOff, Replace } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { Toast } from "@/components/ui/Toast";
import { mc, useMc } from "@/lib/moncafe/client";
import type { ConnectionView } from "@/lib/moncafe/pieces";
import { GoogleSheetsMark, SetupNotice } from "./parts";

export function GoogleSheetsDetail({ onBack }: { onBack: () => void }) {
  const status = useMc(() => mc.status(), "", "status");
  const conns = useMc(() => mc.connections(), "", "connections");
  const sheets = conns.data?.filter((c) => c.piece === "google-sheets") ?? [];
  const [toast, setToast] = useState<string | null>(null);
  const ready = status.data?.db && !conns.error;

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pt-4 pb-14 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-md">
        <button type="button" onClick={onBack} className="rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          Integrations
        </button>
        <ChevronRight className="size-3.5 text-(--color-text-tertiary)" aria-hidden />
        <span className="text-(--color-text-primary)">Google Sheets</span>
      </nav>

      <header className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <GoogleSheetsMark size={64} />
          <h2 className="mt-4 text-page-title font-medium text-(--color-text-primary)">Google Sheets</h2>
          <p className="mt-1 text-body-lg text-(--color-text-secondary)">Connect a sheet for each agent. In the agent, the “Google Sheets → Get Rows” step picks which one it reads.</p>
        </div>
        {sheets.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-body-md text-(--color-text-success)">
            <span className="size-1.5 rounded-circle bg-(--color-success-default)" />
            {sheets.length === 1 ? "1 sheet connected" : `${sheets.length} sheets connected`}
          </span>
        )}
      </header>

      {!status.loading && !ready && <SetupNotice className="mt-8" status={status.data} error={status.error?.message ?? conns.error?.message} />}

      {ready && !conns.loading && (
        <>
          {sheets.length > 0 && (
            <ul className="mt-10 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default)">
              {sheets.map((s) => (
                <SheetRow key={s.id} sheet={s} onChange={conns.reload} onToast={setToast} />
              ))}
            </ul>
          )}
          <AddSheet first={!sheets.length} onDone={(c) => (conns.reload(), setToast(`${c.name} is connected`))} />
        </>
      )}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function AddSheet({ first, onDone }: { first: boolean; onDone: (c: ConnectionView) => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await mc.connectGoogleSheet(url, name));
      setUrl("");
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-10 space-y-3">
      <h3 className="text-subtitle-md font-medium text-(--color-text-primary)">{first ? "Connect a sheet" : "Add another sheet"}</h3>
      <p className="text-body-md text-(--color-text-secondary)">
        In the sheet, click <span className="font-medium text-(--color-text-primary)">Share</span> → set it to{" "}
        <span className="font-medium text-(--color-text-primary)">“Anyone with the link” · Viewer</span>, then paste its link. KoreFi only reads it, the same as opening the link in a browser.
      </p>
      <form onSubmit={submit} className="space-y-3">
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Supplier prices" autoComplete="off" hint="How the sheet shows up when you pick it in an agent." />
        <TextField label="Sheet link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" autoComplete="off" spellCheck={false} error={error ?? undefined} />
        <Button htmlType="submit" type="primary" size="small" loading={busy} disabled={!url.trim()}>
          Connect
        </Button>
      </form>
    </section>
  );
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
function ago(iso: string): string {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

function SheetRow({ sheet, onChange, onToast }: { sheet: ConnectionView; onChange: () => void; onToast: (m: string) => void }) {
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [busy, setBusy] = useState<"preview" | "off" | "replace" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Replacing the link: the same connection reads another sheet, so the agents' steps stay as they are.
  const [replacing, setReplacing] = useState(false);
  const [url, setUrl] = useState("");
  // Disconnecting a sheet agents read asks first: their steps would need another sheet.
  const [confirmOff, setConfirmOff] = useState(false);
  const usedBy = sheet.usedBy ?? [];
  const act = async (what: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const preview = () => (rows ? setRows(null) : act("preview", async () => (setRows((await mc.previewSheet(sheet.id)).rows), onChange())));
  const off = () => {
    if (usedBy.length && !confirmOff) return setConfirmOff(true);
    void act("off", async () => {
      await mc.disconnect(sheet.id);
      onChange();
      onToast(`${sheet.name} is disconnected`);
    });
  };
  const replace = (e: React.FormEvent) => {
    e.preventDefault();
    void act("replace", async () => {
      await mc.replaceSheet(sheet.id, url);
      setReplacing(false);
      setUrl("");
      setRows(null);
      onChange();
      onToast(`${sheet.name} now reads the new sheet`);
    });
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-md font-medium text-(--color-text-primary)">{sheet.name}</span>
          <span className="flex flex-wrap items-center gap-x-2 text-body-sm text-(--color-text-secondary)">
            <a href={sheet.meta.sheetUrl} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-0.5 text-(--color-text-clickable) hover:underline">
              <span className="truncate">Open sheet</span> <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
            </a>
            {sheet.meta.lastRead && (
              <span>
                · Last read {ago(sheet.meta.lastRead.at)}, {sheet.meta.lastRead.rows.toLocaleString("en-US")} rows
              </span>
            )}
            {usedBy.length > 0 && <span>· Used by {usedBy.join(", ")}</span>}
          </span>
        </span>
        <Button size="small" icon={rows ? <EyeOff aria-hidden /> : <Eye aria-hidden />} loading={busy === "preview"} onClick={preview}>
          {rows ? "Hide rows" : "Preview rows"}
        </Button>
        <Button size="small" icon={<Replace aria-hidden />} onClick={() => (setReplacing((r) => !r), setError(null))}>
          Replace link
        </Button>
        <Button type="danger" size="small" loading={busy === "off"} onClick={off}>
          {confirmOff ? "Disconnect anyway" : "Disconnect"}
        </Button>
      </div>

      <p className="mt-2 text-body-sm text-(--color-text-secondary)">
        To update the data, edit this sheet, or in Google Sheets use <span className="font-medium text-(--color-text-primary)">File → Import → Upload → Replace current sheet</span>. KoreFi reads it fresh on every run, so there&apos;s no need to reconnect.
      </p>

      {confirmOff && (
        <p className="mt-3 rounded-large bg-(--color-warning-lightest) px-4 py-3 text-body-md text-(--color-text-primary)">
          {usedBy.join(", ")} {usedBy.length === 1 ? "reads" : "read"} this sheet. Their sheet steps will need another sheet after you disconnect it. To read a new sheet instead, use Replace link: the agents keep working.{" "}
          <button type="button" onClick={() => setConfirmOff(false)} className="text-(--color-text-clickable) hover:underline">
            Keep it
          </button>
        </p>
      )}

      {replacing && (
        <form onSubmit={replace} className="mt-3 space-y-3 rounded-large border border-(--color-border-default) p-4">
          <TextField label="New sheet link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" autoComplete="off" spellCheck={false} hint={`Shared as “Anyone with the link” · Viewer. ${sheet.name} keeps its name, and every agent reading it switches to the new sheet.`} />
          <div className="flex gap-2">
            <Button htmlType="submit" type="primary" size="small" loading={busy === "replace"} disabled={!url.trim()}>
              Save
            </Button>
            <Button size="small" onClick={() => (setReplacing(false), setUrl(""), setError(null))}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {error && <p className="mt-3 rounded-large bg-(--color-danger-lightest) px-4 py-3 text-body-md text-(--color-text-danger)">{error}</p>}

      {rows && (
        <div className="mt-3 overflow-x-auto rounded-large border border-(--color-border-default)">
          {rows.length ? (
            <table className="w-full text-body-sm">
              <thead className="bg-(--color-neutral-lightest) text-(--color-text-secondary)">
                <tr>
                  {Object.keys(rows[0]).map((k) => (
                    <th key={k} className="whitespace-nowrap px-3 py-2 text-left font-medium">
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-(--color-border-default)">
                {rows.map((r, i) => (
                  <tr key={i}>
                    {Object.values(r).map((v, j) => (
                      <td key={j} className="whitespace-nowrap px-3 py-2 text-(--color-text-primary)">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-3 py-3 text-body-sm text-(--color-text-secondary)">The sheet has no rows under its header yet.</p>
          )}
        </div>
      )}
    </li>
  );
}

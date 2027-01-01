// Google Sheets, Mon' Cafe only: reads a public sheet ("Anyone with the link can view") through its CSV
// export — the same data a browser gets from File → Download → CSV. No API key or sign-in.
import { isDemoOrg } from "./org";

import { apiFetch } from "./apiCalls";

export class SheetError extends Error {}

export function sheetId(url: string): string {
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(url.trim());
  if (!m) throw new SheetError("That doesn't look like a Google Sheets link. Copy it from the sheet's address bar.");
  return m[1];
}

function exportUrl(url: string, sheetName?: string): string {
  const id = sheetId(url);
  if (sheetName?.trim()) return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName.trim())}`;
  // No gid in the link → the first tab. Don't assume gid=0: an uploaded CSV's first tab gets a random gid.
  const gid = /[#&?]gid=(\d+)/.exec(url)?.[1];
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ""}`;
}

/** A minimal CSV reader: quoted fields, escaped quotes ("" inside a field), CRLF or LF rows. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\r") {
      // the paired \n (if any) ends the row
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== ""));
}

/** Reads a public sheet's rows, the first row as column names. Throws SheetError with a friendly message if it can't. */
export async function fetchSheetRows(sheetUrl: string, sheetName?: string): Promise<Record<string, string>[]> {
  const res = await apiFetch({ service: "sheets", op: "Read a sheet", check: (b) => (/^\s*<(!DOCTYPE )?html/i.test(b) ? "Google sent a web page, not the sheet: it may not be shared" : null) }, exportUrl(sheetUrl, sheetName), { cache: "no-store" });
  const text = await res.text();
  if (!res.ok || /^\s*<!DOCTYPE html|^\s*<html/i.test(text)) throw new SheetError('Couldn\'t read that sheet. Share it as "Anyone with the link can view", then try again.');
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim() || `col_${i + 1}`, r[i] ?? ""])));
}

/** A sheet's date cell as yyyy-mm-dd: 2026-11-30 or 11/30/2026 (Google Sheets' US format). */
export function toIsoDay(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  // An Excel date that came through as its serial number (days since 1899-12-30).
  m = /^(\d{5})(?:\.\d+)?$/.exec(s);
  return m ? new Date(Date.UTC(1899, 11, 30) + Number(m[1]) * 86400000).toISOString().slice(0, 10) : null;
}

const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/**
 * Yesterday's rows and the same day a week before. A sheet that doesn't have yesterday yet (it's uploaded, not live)
 * gives its latest day before today instead; `latest` says so.
 */
export function yesterdayVsLastWeek(rows: Record<string, string>[], column: string, now = new Date()) {
  if (!rows.length) return { rows, day: null, compareDay: null, latest: false };
  if (!(column in rows[0])) throw new SheetError(`The sheet has no "${column}" column. Its columns are: ${Object.keys(rows[0]).join(", ")}.`);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const yesterday = shift(today, -1);
  const dates = rows.map((r) => toIsoDay(r[column]));
  const have = [...new Set(dates.filter((d): d is string => !!d && d <= yesterday))].sort();
  const day = have.includes(yesterday) ? yesterday : have.at(-1);
  if (!day) throw new SheetError(`No rows dated before today in the "${column}" column.`);
  const compareDay = shift(day, -7);
  return { rows: rows.filter((_, i) => dates[i] === day || dates[i] === compareDay), day, compareDay, latest: day !== yesterday };
}

/** The fallback name when none is given: the id's start is enough to tell sheets apart. */
export const sheetLabel = (sheetUrl: string) => `Google Sheet · ${sheetId(sheetUrl).slice(0, 8)}…`;

// ───────── Writing ─────────
// Writing needs the owner's Google account, so it goes through a small Apps Script web app they deploy once
// (scripts/moncafe-sheets-writer.gs): MONCAFE_SHEETS_WEBHOOK is its /exec address, MONCAFE_SHEETS_TOKEN the shared
// secret it checks. No Google Cloud project, key file or library.

/** It writes as KoreFi's own Google account, so only for the demo. */
export const sheetWriterConfigured = () => isDemoOrg() && !!process.env.MONCAFE_SHEETS_WEBHOOK?.trim();

export type SheetCell = string | number;

/**
 * One tab to write, replacing what's in it (made if missing). Rows are 0-based indexes: `title` bold 12 pt,
 * `header` bold on the green header fill, `bold` bold, `highlight` the yellow "needs a look" fill. `widths` in pixels
 * from column A (blank keeps the default), `wrap` wraps and top-aligns every cell, `index` is the tab's place (1 = first).
 */
export type TabWrite = { tab: string; rows: SheetCell[][]; index?: number; widths?: (number | null)[]; title?: number[]; header?: number[]; bold?: number[]; highlight?: number[]; wrap?: boolean };

/** The writer always answers 200; whether it worked is inside. */
function writerError(body: string): string | null {
  try {
    const out = JSON.parse(body) as { ok?: boolean; error?: string };
    return out.ok ? null : out.error || "The writer couldn't write the tabs";
  } catch {
    return "The writer didn't answer with JSON";
  }
}

/** Rewrites tabs of a sheet in one call to the Sheets writer. */
export async function writeSheetTabs(sheetUrl: string, tabs: TabWrite[], signal?: AbortSignal): Promise<{ tabs: string[]; rows: number }> {
  if (!isDemoOrg()) throw new SheetError("Writing to Google Sheets isn't set up for this restaurant yet.");
  const hook = process.env.MONCAFE_SHEETS_WEBHOOK?.trim();
  if (!hook) throw new SheetError("The Sheets writer isn't set up (MONCAFE_SHEETS_WEBHOOK).");
  const res = await apiFetch({ service: "sheets", op: "Write to a sheet", check: writerError }, hook, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ token: process.env.MONCAFE_SHEETS_TOKEN ?? "", id: sheetId(sheetUrl), tabs }),
    redirect: "follow",
    cache: "no-store",
    signal,
  });
  const text = await res.text();
  let out: { ok?: boolean; error?: string; rows?: number } = {};
  try {
    out = JSON.parse(text);
  } catch {
    throw new SheetError(res.ok ? "The Sheets writer answered with something other than JSON: is MONCAFE_SHEETS_WEBHOOK the web app's /exec address, open to Anyone?" : `The Sheets writer answered ${res.status}.`);
  }
  if (!out.ok) throw new SheetError(out.error || "The Sheets writer couldn't write the tabs.");
  return { tabs: tabs.map((t) => t.tab), rows: out.rows ?? tabs.reduce((n, t) => n + t.rows.length, 0) };
}

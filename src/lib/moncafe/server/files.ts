// Files the owner gives the Auto ordering agent instead of an API: today's shifts (a 7shifts export, any schedule as
// CSV or Excel, or a Google Sheet link) and the order list. They come from the KoreFi chat (api/moncafe/files) or
// as a Telegram document or link (scheduler), and are kept one per kind in mc_connections (piece "file-upload").
// A Sheet link is kept as a link and read again on every run, so edits in the sheet count. Server only.

import * as XLSX from "xlsx";
import { db } from "./db";
import { fetchSheetRows, parseCsv } from "./sheets";

export const FILES_PIECE = "file-upload";
export type FileKind = "shifts" | "order-list" | "staff";
export const FILE_KINDS: FileKind[] = ["shifts", "order-list", "staff"];
export const isFileKind = (k: unknown): k is FileKind => (FILE_KINDS as unknown[]).includes(k);
export const KIND_NAME: Record<FileKind, string> = { shifts: "today's shifts", "order-list": "the order list", staff: "your staff and their availability" };
export const COLUMNS: Record<FileKind, string> = { shifts: "Date, Outlet, Name, Start and End (Role if you have it)", "order-list": "Supplier, Item and Usual amount (Unit and Order days if you have them)", staff: "Name, Outlet, Role, Days, From, To and Max hours (Phone if you have it)" };

type Rows = Record<string, string>[];
/** `from`: where it came in. `sheetUrl`: a Google Sheet, read again each time. `at`: when it came in (ms). */
export type StoredFile = { kind: FileKind; name: string; from: "chat" | "telegram"; at: number; rows: Rows; sheetUrl?: string };
type Row = { id: string; meta: StoredFile };

/** A CSV, Excel (.xlsx, .xls) file's first sheet as rows, the first row as column names. */
export function rowsFromFile(bytes: Uint8Array, name: string): Rows {
  if (/\.(xlsx|xlsm|xls)$/i.test(name)) {
    const book = XLSX.read(bytes, { type: "array", cellDates: true });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet) return [];
    // Formatted text: dates as yyyy-mm-dd, times as the sheet shows them ("7:00 AM").
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: false, defval: "", dateNF: "yyyy-mm-dd" }).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), String(v ?? "").trim()])));
  }
  if (!/\.(csv|txt)$/i.test(name)) throw new FileError("Send a CSV or Excel file (.csv, .xlsx or .xls).");
  const [header, ...body] = parseCsv(new TextDecoder().decode(bytes).replace(/^﻿/, ""));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim() || `col_${i + 1}`, (r[i] ?? "").trim()])));
}

/** A problem with the file the owner can fix: shown to them as it is. */
export class FileError extends Error {}

async function rowFor(kind: FileKind): Promise<Row | undefined> {
  return (await db.select<Row>("mc_connections", { org: "eq.moncafe", piece: `eq.${FILES_PIECE}`, order: "created_at.desc" })).find((r) => r.meta?.kind === kind);
}

/** The file kept for `kind`, a Sheet read again now. Undefined: none yet. */
export async function readFile(kind: FileKind): Promise<StoredFile | undefined> {
  const r = await rowFor(kind);
  if (!r) return undefined;
  const f = r.meta;
  if (!f.sheetUrl) return f;
  try {
    return { ...f, rows: await fetchSheetRows(f.sheetUrl) };
  } catch {
    return f; // the sheet stopped being shared: the rows read when it was given
  }
}

/** Keeps the file for `kind` in place of the last one. `check` throws a FileError if its columns are wrong. */
export async function keepFile(f: Omit<StoredFile, "at">, check: (rows: Rows) => string): Promise<{ file: StoredFile; summary: string }> {
  if (!f.rows.length) throw new FileError("That file is empty.");
  const summary = check(f.rows);
  const file: StoredFile = { ...f, at: Date.now() };
  const old = await rowFor(f.kind);
  if (old) await db.update("mc_connections", old.id, { name: f.name, meta: file });
  else await db.insert("mc_connections", { org: "moncafe", piece: FILES_PIECE, name: f.name, secret: "", meta: file });
  return { file, summary };
}

/** A Google Sheet link in a message, if there is one. */
export const sheetLinkIn = (text: string) => /https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+[^\s]*/.exec(text)?.[0];

/** A Sheet link, read now: its rows, so it can be checked and kept. */
export async function rowsFromSheet(url: string): Promise<Rows> {
  return fetchSheetRows(url);
}

/** Rows as CSV (the samples the chat offers). */
export function toCsv(rows: Record<string, string | number>[]): string {
  if (!rows.length) return "";
  const head = Object.keys(rows[0]);
  const cell = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [head.join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\n");
}

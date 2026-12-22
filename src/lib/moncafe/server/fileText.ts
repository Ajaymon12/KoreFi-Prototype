// Any file an owner has lying around, as something the AI can read: photos and PDFs go as they are, the rest as text.
// Server only.
import * as XLSX from "xlsx";
import { SetupError } from "./setupError";
import { extOf, READABLE } from "../setup";

const IMAGE: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", pdf: "application/pdf" };
export const isSheet = (name: string) => ["xlsx", "xlsm", "xls", "csv"].includes(extOf(name));

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** A Word file is a zip with the text in word/document.xml. */
function wordText(bytes: Uint8Array): string {
  const entry = XLSX.CFB.find(XLSX.CFB.read(bytes, { type: "array" }), "/word/document.xml");
  if (!entry) throw new Error("no document.xml");
  return new TextDecoder()
    .decode(new Uint8Array(entry.content as unknown as ArrayLike<number>))
    .replace(/<\/w:p>\s*<\/w:tc>/g, " | ")
    .replace(/<\/w:(p|tr)>|<w:br\b[^>]*>/g, "\n")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (name ? (ENTITY[name.toLowerCase()] ?? all) : String.fromCodePoint(Math.min(0x10ffff, parseInt(dec ?? hex, dec ? 10 : 16)))));
}

export type Readable = { mimeType: string; bytes: Buffer } | { text: string };

export function readable(bytes: Uint8Array, name: string): Readable {
  const ext = extOf(name);
  if (IMAGE[ext]) return { mimeType: IMAGE[ext], bytes: Buffer.from(bytes) };
  if (!READABLE.includes(ext)) throw new SetupError(ext === "doc" ? "Save it as .docx or PDF and add it again." : "KoreFi can't read this kind of file.");
  try {
    if (ext === "docx") return { text: wordText(bytes) };
    if (isSheet(name) && ext !== "csv") {
      const book = XLSX.read(bytes, { type: "array" });
      return { text: book.SheetNames.map((n) => `${n}\n${XLSX.utils.sheet_to_csv(book.Sheets[n], { blankrows: false })}`).join("\n\n") };
    }
  } catch {
    throw new SetupError("This file couldn't be opened. If it has a password, remove it and try again.");
  }
  return { text: new TextDecoder().decode(bytes).replace(/^\uFEFF/, "") };
}

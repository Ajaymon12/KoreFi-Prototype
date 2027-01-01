// Figures in text, and where they came from. Shared by the AI Agent's check (server/agent.ts: every number in its
// answer must be in what its tools returned) and a run's figure trace (builder: each number a step sent, matched to
// the earlier step and field it came from). Client-safe: no server imports.

/** "$1,234.56", "18%", "$23.1k", "33": an optional $, the digits, decimals, and %, k or M. Not "71st". */
export const NUM = /(\$)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?!\d|st\b|nd\b|rd\b|th\b)\s*(%|k\b|K\b|m\b|M\b)?/g;

export const scale = (unit?: string) => (unit === "k" || unit === "K" ? 1_000 : unit === "m" || unit === "M" ? 1_000_000 : 1);

export type Found = { text: string; value: number; money: boolean; unit?: string };

/**
 * The figures worth checking in a text. Small plain counts (under 10) and years are left out: "3 outlets" or
 * "2026" aren't claims about the books.
 */
const DATE_BEFORE = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*(?:\d{1,2}\s*[–-]\s*)?$/i;

export function figuresIn(text: string): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(NUM)) {
    // Dates ("Dec 14–20") and clock times ("11:30") aren't figures.
    const at = m.index ?? 0;
    if (!m[1] && DATE_BEFORE.test(text.slice(Math.max(0, at - 14), at))) continue;
    if (text[at - 1] === ":" || text[at + m[0].trimEnd().length] === ":") continue;
    const money = !!m[1];
    const unit = m[4];
    const value = Number(`${m[2].replace(/,/g, "")}${m[3] ?? ""}`) * scale(unit);
    if (!money && !unit && value < 10) continue;
    if (!money && !unit && !m[2].includes(",") && value >= 1990 && value <= 2100) continue;
    out.push({ text: m[0].trim(), value, money, unit });
  }
  return out;
}

/** Whether a known value is the figure: equal once rounded, or within half a percent (5% for "23.1k"-style). */
export function sameFigure(f: Found, known: number): boolean {
  const k = Math.abs(known);
  const rough = f.unit === "k" || f.unit === "K" || f.unit === "m" || f.unit === "M";
  const tol = rough ? f.value * 0.05 : Math.max(0.5, Math.abs(f.value) * 0.005);
  return Math.abs(k - f.value) <= tol || Math.round(k) === Math.round(f.value);
}

export type Known = { value: number; path: (string | number)[] };

/** Every number anywhere in a value, with where it sits: numeric fields, and numbers inside text ("$1,234"). */
/** Fields whose numbers are ids or dates, not amounts. */
const ID_KEYS = new Set(["id", "message_id", "update_id", "chat", "date", "at", "since", "ms", "version"]);

export function numbersIn(v: unknown, path: (string | number)[] = [], out: Known[] = []): Known[] {
  if (ID_KEYS.has(String(path.at(-1)))) return out;
  if (typeof v === "number" && Number.isFinite(v)) out.push({ value: v, path });
  else if (typeof v === "string") for (const m of v.matchAll(NUM)) out.push({ value: Number(`${m[2].replace(/,/g, "")}${m[3] ?? ""}`) * scale(m[4]), path });
  else if (Array.isArray(v)) v.forEach((x, i) => numbersIn(x, [...path, i], out));
  else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => numbersIn(x, [...path, k], out));
  return out;
}

// ───────── A run's figure trace ─────────

export type Source = { step: string; title: string; number: number; output: unknown };
export type Traced = { text: string; from: { step: string; title: string; number: number; path: (string | number)[] } | null };

/** Fields that hold ids and settings, not figures for the owner (a chat id, a phone number, minutes to wait). */
const NOT_FIGURES = new Set(["auth", "chat_id", "to", "url", "phone", "minutes", "hour", "minute", "day_of_the_week", "model", "message_id", "call_after", "weeks"]);

/** The text a step showed or sent: its filled-in input fields, and the words it came back with (AI steps). */
export function shownText(input: unknown, output: unknown): string {
  const parts: string[] = [];
  if (input && typeof input === "object") for (const [k, v] of Object.entries(input)) if (!NOT_FIGURES.has(k) && typeof v === "string") parts.push(v);
  if (output && typeof output === "object" && typeof (output as { text?: unknown }).text === "string") parts.push((output as { text: string }).text);
  return parts.join("\n").replace(/<[^>]+>/g, " ");
}

/**
 * Each figure in `text`, matched to the latest earlier step whose output holds it (the step nearest it is most
 * likely the one it was filled in from). `from: null`: no earlier step has it, so something worked it out itself.
 */
export function traceFigures(text: string, sources: Source[]): Traced[] {
  const seen = new Set<string>();
  const known = sources.map((s) => ({ s, nums: numbersIn(s.output) }));
  const out: Traced[] = [];
  for (const f of figuresIn(text)) {
    if (seen.has(f.text)) continue;
    seen.add(f.text);
    let from: Traced["from"] = null;
    for (let i = known.length - 1; i >= 0 && !from; i--) {
      const hit = known[i].nums.find((k) => sameFigure(f, k.value));
      if (hit) from = { step: known[i].s.step, title: known[i].s.title, number: known[i].s.number, path: hit.path };
    }
    out.push({ text: f.text, from });
  }
  return out;
}

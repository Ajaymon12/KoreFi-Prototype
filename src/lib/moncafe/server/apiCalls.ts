// Counts every call the engine makes to an outside service, for the API monitor (/admin → API monitor). Server only.
// Calls are added up in memory by hour and saved as one row per hour per running server (table in supabase/api-monitor.sql), so polling
// every few seconds doesn't mean a database write each time. A server only ever writes its own rows: no two compete.
// Never kept: addresses, keys, what was sent, or what came back. A failure keeps its status and the service's own
// error message, with emails, phone numbers and keys taken out.

import { after } from "next/server";
import { callsTable, dbConfigured } from "./db";

const KEEP_DAYS = 8;
/** Calls that worked and happen all the time (polling, database reads) are saved at most this often. */
const ROUTINE_SAVE = 60_000;
const MAX_FAILURES = 10;

export type OpCount = { n: number; failed: number; ms: number; max: number; /** Estimated US dollars (prices). */ cost?: number; okAt?: number; failAt?: number };
export type Failure = { at: number; service: string; op: string; status: number | null; message: string; times: number };
/** One server's calls in one hour. `ops` keys are "service|op". */
export type HourCalls = { hour: string; from: string; ops: Record<string, OpCount>; failures: Failure[] };
type Kept = { id: string; dirty: boolean; saved: boolean; data: HourCalls };
type State = { hours: Map<string, Kept>; savedAt: number; waitingSince: number; saving: boolean; warned?: string };

const g = globalThis as unknown as { __kfApiCalls?: State };
const state = (): State => (g.__kfApiCalls ??= { hours: new Map(), savedAt: 0, waitingSince: 0, saving: false });

const FROM = process.env.VERCEL ? (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "Vercel") : "Local computer";

export type Call = {
  service: string;
  /** What the call does, in plain words. Never an address: Telegram's holds the bot's key. */
  op: string;
  routine?: boolean;
  /** false: keep only the status of a failure: a web request step's answer could hold anything, and OpenAI's can repeat part of the key. */
  readError?: boolean;
  /** For services that answer 200 with an error inside: what's wrong with this body, or null. */
  check?: (body: string) => string | null;
};

/** fetch, counted. Returns and throws exactly what fetch does. */
export async function apiFetch(call: Call, url: string, init?: RequestInit): Promise<Response> {
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    // Called off by whoever asked (someone talked over KoreFi's voice): the service did nothing wrong.
    if (!(e instanceof Error && e.name === "AbortError")) note(call, Date.now() - t0, { status: null, message: networkReason(e) });
    throw e;
  }
  const ms = Date.now() - t0;
  let failure: { status: number | null; message: string } | null = null;
  try {
    if (!res.ok) failure = { status: res.status, message: call.readError === false ? "" : clean(errorIn(await res.clone().text())) };
    else if (call.check) {
      const wrong = call.check(await res.clone().text());
      if (wrong) failure = { status: res.status, message: clean(wrong) };
    }
  } catch {
    if (!res.ok) failure = { status: res.status, message: "" };
  }
  note(call, ms, failure);
  return res;
}

function networkReason(e: unknown): string {
  if (e instanceof Error && e.name === "TimeoutError") return "Timed out";
  const code = (e as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof code === "string" ? `Couldn't connect (${code})` : "Couldn't connect";
}

/** The message inside an error answer. Anything that isn't JSON with a message is left out rather than kept whole. */
export function errorIn(body: string): string {
  try {
    const j = JSON.parse(body);
    const o = Array.isArray(j) ? j[0] : j;
    const m = o?.error?.message ?? o?.errors?.[0]?.message ?? o?.error_message ?? o?.message ?? o?.description ?? o?.error;
    return typeof m === "string" ? m : "";
  } catch {
    return "";
  }
}

/** Takes out what could identify someone or let someone in. */
export const clean = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\b\d{5,}:[\w-]{20,}/g, "[key]")
    .replace(/\b(?=[\w-]*\d)[\w-]{20,}/g, "[key]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]")
    .trim()
    .slice(0, 200);

/** The row for the hour `now` is in, marked to be saved. */
function thisHour(now: number): Kept {
  const s = state();
  const hour = `${new Date(now).toISOString().slice(0, 13)}:00:00.000Z`;
  let kept: Kept | undefined = s.hours.get(hour);
  if (!kept) s.hours.set(hour, (kept = { id: crypto.randomUUID(), dirty: true, saved: false, data: { hour, from: FROM, ops: {}, failures: [] } }));
  kept.dirty = true;
  return kept;
}

/** Adds what a call cost, once the answer says how much it used. `cost` null: no price is known, so nothing is added. */
export function addCost(service: string, op: string, cost: number | null) {
  if (cost === null || !Number.isFinite(cost) || cost <= 0) return;
  const c = (thisHour(Date.now()).data.ops[`${service}|${op}`] ??= { n: 0, failed: 0, ms: 0, max: 0 });
  c.cost = (c.cost ?? 0) + cost;
  saveSoon(false);
}

function note(call: Call, ms: number, failure: { status: number | null; message: string } | null) {
  const now = Date.now();
  const kept = thisHour(now);
  const c = (kept.data.ops[`${call.service}|${call.op}`] ??= { n: 0, failed: 0, ms: 0, max: 0 });
  c.n++;
  c.ms += ms;
  c.max = Math.max(c.max, ms);
  if (!failure) c.okAt = now;
  else {
    c.failed++;
    c.failAt = now;
    const list: Failure[] = kept.data.failures;
    const same = list.find((f) => f.service === call.service && f.op === call.op && f.status === failure.status && f.message === failure.message);
    if (same) {
      same.times++;
      same.at = now;
    } else {
      list.push({ at: now, service: call.service, op: call.op, ...failure, times: 1 });
      if (list.length > MAX_FAILURES) list.sort((a, b) => a.at - b.at).shift();
    }
  }
  saveSoon(!!call.routine && !failure);
}

function saveSoon(routine: boolean) {
  const s = state();
  const now = Date.now();
  if (!dbConfigured()) return;
  if (routine && now - s.savedAt < ROUTINE_SAVE) return;
  // One save at a time; one that never ran (its server was stopped) is given up on after two minutes.
  if (s.waitingSince && now - s.waitingSince < 120_000) return;
  s.waitingSince = now;
  // On Vercel nothing runs once the answer is sent, except what's given to after().
  if (process.env.VERCEL) {
    try {
      after(saveCalls);
      return;
    } catch {}
  }
  const t = setTimeout(() => void saveCalls(), 5_000);
  (t as { unref?: () => void }).unref?.(); // never keeps a script open
}

async function saveCalls() {
  const s = state();
  s.waitingSince = 0;
  if (s.saving) return;
  s.saving = true;
  s.savedAt = Date.now();
  try {
    const newest = [...s.hours.keys()].sort().at(-1);
    for (const [hour, k] of [...s.hours]) {
      if (k.dirty) {
        const first = !k.saved;
        k.dirty = false;
        try {
          await callsTable.keep({ id: k.id, hour, data: k.data });
        } catch (e) {
          k.dirty = true;
          throw e;
        }
        k.saved = true;
        if (first) await callsTable.prune(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString());
      }
      if (hour !== newest && !k.dirty) s.hours.delete(hour);
    }
  } catch (e) {
    // Supabase is out of reach, or the table isn't there yet: the counts stay here and go with the next save, for up to two days.
    for (const hour of [...s.hours.keys()].sort().slice(0, -48)) s.hours.delete(hour);
    const why = e instanceof Error ? e.message : String(e);
    if (s.warned !== why) console.warn("[api monitor] not saved:", why);
    s.warned = why;
  } finally {
    s.saving = false;
  }
}

/** This server's own hours, which may be newer than what's saved. */
export const liveHours = () => [...state().hours.values()].map((k) => ({ id: k.id, data: k.data }));

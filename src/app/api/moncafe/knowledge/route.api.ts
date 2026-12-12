import { handler } from "@/lib/moncafe/server/http";
import { getKnowledge, saveKnowledge } from "@/lib/moncafe/server/knowledge";
import { appOf, FIELD_MAX, FOLLOW_UPS, LIMIT_KEYS, LIMITS, NOTE_MAX, NOTES, parseHours, parseTime, ROLE_IDS, SHIFT_KEYS, type Knowledge, type NoteKey } from "@/lib/moncafe/knowledge";
import { validTz } from "@/lib/moncafe/time";

export const dynamic = "force-dynamic";

/** What KoreFi knows about Mon' Cafe (Settings), read by every AI step. */
export const GET = handler(async () => Response.json(await getKnowledge()));

/** Takes any part of it: notes, outlets, managers, shift needs, pay or the schedule rules. */
export const PUT = handler(async (req: Request) => {
  const body = ((await req.json().catch(() => null)) ?? {}) as Partial<Knowledge>;
  const bad = (error: string) => Response.json({ error }, { status: 400 });
  const field = (v: unknown) => typeof v === "string" && v.length <= FIELD_MAX;
  const current = await getKnowledge();
  const patch: Partial<Knowledge> = {};

  for (const key of Object.keys(NOTES) as NoteKey[]) {
    const v: unknown = body[key];
    if (v === undefined) continue;
    if (typeof v !== "string" || v.length > NOTE_MAX) return bad(`Keep “${NOTES[key]}” under ${NOTE_MAX.toLocaleString("en-US")} characters.`);
    patch[key] = v.trim();
  }
  // The same managers and outlets as before: only their details change here.
  const managers = body.managers;
  if (managers !== undefined) {
    const next = current.managers.map((m) => (Array.isArray(managers) ? managers.find((x) => x?.id === m.id) : undefined));
    if (!next.every((m) => m && field(m.name) && m.name.trim() && field(m.works))) return bad("Each manager needs a name.");
    patch.managers = next.map((m) => ({ id: m!.id, name: m!.name.trim(), works: m!.works.trim() }));
  }
  const outlets = body.outlets;
  if (outlets !== undefined) {
    const next = current.outlets.map((o) => (Array.isArray(outlets) ? outlets.find((x) => x?.name === o.name) : undefined));
    if (!next.every((o) => o && field(o.weekdays) && field(o.weekends) && current.managers.some((m) => m.id === o.managerId))) return bad("Each outlet needs its hours and a manager.");
    const unread = next.find((o) => !parseHours(o!.weekdays) || !parseHours(o!.weekends));
    if (unread) return bad(`Write ${unread.name}'s hours like “6:30 AM–7 PM”.`);
    patch.outlets = next.map((o) => ({ name: o!.name, weekdays: o!.weekdays.trim(), weekends: o!.weekends.trim(), managerId: o!.managerId }));
  }
  const within = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  const { shifts, pay, limits } = body;
  if (shifts !== undefined) {
    if (typeof shifts?.changeover !== "string" || parseTime(shifts.changeover) === null) return bad("Write the changeover time like “2 PM”.");
    if (!SHIFT_KEYS.every((k) => ROLE_IDS.every((r) => within(shifts.needs?.[k]?.[r], 0, 20) && Number.isInteger(shifts.needs[k][r])))) return bad("Use whole numbers from 0 to 20 for staff.");
    patch.shifts = { changeover: shifts.changeover.trim(), needs: Object.fromEntries(SHIFT_KEYS.map((k) => [k, Object.fromEntries(ROLE_IDS.map((r) => [r, shifts.needs[k][r]]))])) as Knowledge["shifts"]["needs"] };
  }
  if (pay !== undefined) {
    if (!ROLE_IDS.every((r) => within(pay?.[r], 1, 200))) return bad("Pay needs an amount between $1 and $200 an hour.");
    patch.pay = Object.fromEntries(ROLE_IDS.map((r) => [r, pay[r]])) as Knowledge["pay"];
  }
  if (limits !== undefined) {
    const off = LIMIT_KEYS.find((k) => !within(limits?.[k], LIMITS[k].min, LIMITS[k].max));
    if (off) return bad(`${LIMITS[off].label}: use a number from ${LIMITS[off].min} to ${LIMITS[off].max}.`);
    patch.limits = Object.fromEntries(LIMIT_KEYS.map((k) => [k, limits[k]])) as Knowledge["limits"];
  }
  if (body.timezone !== undefined) {
    if (!validTz(body.timezone)) return bad("Pick a time zone from the list.");
    patch.timezone = body.timezone;
  }
  if (body.followUps !== undefined) {
    const f = body.followUps as Record<string, unknown>;
    if (!f || typeof f !== "object" || Object.entries(f).some(([k, v]) => !(k in FOLLOW_UPS) || typeof v !== "boolean")) return bad("Unknown follow-up message.");
    patch.followUps = { ...current.followUps, ...(f as Knowledge["followUps"]) };
  }
  if (body.schedulingApp !== undefined) {
    if (body.schedulingApp !== "" && !appOf(body.schedulingApp)) return bad("Pick a scheduling app from the list.");
    patch.schedulingApp = body.schedulingApp;
  }
  return Response.json(await saveKnowledge(patch));
});

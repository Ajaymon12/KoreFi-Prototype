// What someone's Claude can read and add about their restaurant: the same knowledge base setup and My restaurant fill in.
// It adds; a saved entry is only changed when the person said so. Nothing can be removed from here. Server only.
import { editKnowledge, getKnowledge } from "../knowledge";
import { currentOrg, isDemoOrg } from "../org";
import { record } from "../people";
import { addedByClaude, withOutlets } from "../setup";
import { parseFound } from "../setupRead";
import { addedSince, foundText, mergeFound, withoutConflicts } from "../../found";
import { noteMax, type Knowledge } from "../../knowledge";
import { hoursText, withHours } from "../../storeHours";
import type { Me } from "../../people";
import { missingInfo, SETUP_NOTES, type SetupNote } from "../../setup";

export class InfoError extends Error {}

/** What Claude calls each part. */
const KEYS: Record<SetupNote, string> = { about: "about", menu: "menu", recipes: "recipes", howTo: "how_tos", suppliers: "suppliers", opening: "opening_checklist" };
const notesOf = (k: Knowledge) => Object.fromEntries(SETUP_NOTES.map((n) => [n, k[n]])) as Record<SetupNote, string>;
const outletsOf = (k: Knowledge) => k.outlets.map(({ name, weekdays, weekends }) => ({ name, weekdays, weekends }));
const page = (origin: string) => `${origin}${isDemoOrg() ? "/restaurant" : "/welcome"}`;

export const INFO_SCHEMA = {
  type: "object",
  properties: {
    about: { type: "string", description: "One to three plain sentences: what they serve, where, how they sell." },
    menu: { type: "string", description: "What customers can order. One line per section: \"Coffee: latte, cold brew\". Item names only, no prices." },
    recipes: { type: "string", description: "One line per recipe: \"Latte (12 oz): 2 shots, 9 oz steamed milk. Pour milk over shots\". Amounts, times and temperatures exactly as written." },
    how_tos: { type: "string", description: "Rules and how staff do things, one line each: \"Refunds: the shift lead approves any refund over $15\"." },
    suppliers: { type: "string", description: "One line each: \"Milk and dairy: order by 2 PM for next-morning delivery\"." },
    opening_checklist: { type: "string", description: "One opening task per line, in order." },
    outlets: {
      type: "array",
      items: { type: "object", properties: { name: { type: "string", description: "Neighborhood, street or town, without the restaurant's name." }, weekdays: { type: "string", description: "Monday to Friday hours, like 6:30 AM–7 PM. Leave out if unknown." }, weekends: { type: "string", description: "Weekend hours, the same way." } }, required: ["name"] },
    },
    timezone: { type: "string", description: "IANA time zone of where they are, like America/Chicago." },
    replace_existing: { type: "boolean", description: "Use your version where KoreFi has a different one saved. Only after the person has seen both and said yes." },
  },
};

export async function readRestaurant(origin: string) {
  const k = await getKnowledge();
  const notes = notesOf(k);
  return { restaurant: currentOrg().name, timezone: k.timezone, outlets: k.outlets.map((o, i) => (o.days ? { name: o.name, hours: hoursText(o.days) } : outletsOf(k)[i])), ...Object.fromEntries(SETUP_NOTES.map((n) => [KEYS[n], notes[n]])), still_missing: missingInfo(notes, k.outlets), characters_left: Object.fromEntries(SETUP_NOTES.map((n) => [KEYS[n], noteMax(n) - notes[n].length])), see_it_in_korefi: page(origin) };
}

export async function addInfo(a: Record<string, unknown>, origin: string, req: Request, me: Me) {
  // Tidied exactly like what KoreFi reads from a file.
  const found = parseFound(JSON.stringify({ ...Object.fromEntries(SETUP_NOTES.map((n) => [n, a[KEYS[n]]])), outlets: a.outlets, timezone: a.timezone }));
  if (!Object.keys(found.notes).length && !found.outlets.length && !found.timezone) throw new InfoError("There was nothing in that KoreFi can use, so nothing was saved.");
  if (isDemoOrg() && (found.outlets.length || found.timezone)) throw new InfoError("Outlets, hours and the time zone are changed in KoreFi, not from here. Nothing was saved. Send the rest without them.");
  const replace = a.replace_existing === true;
  let before!: Knowledge;
  let differs: ReturnType<typeof withoutConflicts>["differs"] = [];
  const after = await editKnowledge((now) => {
    before = now;
    const saved = notesOf(now);
    const split = replace ? { notes: found.notes, differs: [] } : withoutConflicts(saved, found.notes);
    differs = split.differs;
    const { notes } = mergeFound(replace && found.notes.about ? { ...saved, about: "" } : saved, [split]);
    for (const n of SETUP_NOTES) if (notes[n].length > noteMax(n) && notes[n] !== saved[n]) throw new InfoError(`${KEYS[n]} would be ${(notes[n].length - noteMax(n)).toLocaleString("en-US")} characters too long, so nothing was saved. Ask which to leave out, or shorten the wording without changing amounts.`);
    // Only the hours that were sent: new weekday hours leave the weekend's alone.
    const hours = now.outlets.map((o) => {
      const f = replace && found.outlets.find((x) => x.name.toLowerCase() === o.name.toLowerCase());
      return f ? withHours(o, { weekdays: f.weekdays || o.weekdays, weekends: f.weekends || o.weekends }) : o;
    });
    return { ...notes, ...(found.outlets.length && { outlets: withOutlets(hours, found.outlets) }), ...(found.timezone && { timezone: found.timezone }) };
  });
  const hoursDiffer = found.outlets.filter((f) => (f.weekdays || f.weekends) && after.outlets.some((o) => o.name.toLowerCase() === f.name.toLowerCase() && ((f.weekdays && o.weekdays !== f.weekdays) || (f.weekends && o.weekends !== f.weekends))));
  // Hours and zones KoreFi couldn't read are said, not dropped quietly.
  const unread = [
    ...(Array.isArray(a.outlets) ? (a.outlets as Record<string, unknown>[]) : []).flatMap((o) => (["weekdays", "weekends"] as const).filter((d) => o?.[d] && !found.outlets.find((f) => f.name.toLowerCase() === String(o.name ?? "").trim().toLowerCase())?.[d]).map((d) => `${String(o.name)}'s ${d} hours ("${String(o[d]).slice(0, 60)}"). Write them like 6:30 AM–7 PM, or leave them out if they differ by day.`)),
    ...(a.timezone && !found.timezone ? [`timezone "${String(a.timezone).slice(0, 60)}"`] : []),
  ];
  const news = addedSince({ notes: notesOf(before), outlets: outletsOf(before) }, { notes: notesOf(after), outlets: outletsOf(after) });
  const added = foundText(news) || (news.notes.about ? "the description" : found.timezone && before.timezone !== after.timezone ? "the time zone" : "");
  if (!isDemoOrg()) await addedByClaude({ zoned: !!found.timezone });
  if (added) await record(req, { action: "restaurant", text: "Added to the knowledge base with Claude", detail: added }, me);
  return {
    saved: added || "Nothing new: KoreFi already had it.",
    ...((differs.length || hoursDiffer.length) && {
      not_saved_because_korefi_has_something_else: [...differs.map((d) => ({ part: KEYS[d.in], saved: d.saved, yours: d.sent })), ...hoursDiffer.map((f) => ({ part: "hours", saved: outletsOf(after).find((o) => o.name.toLowerCase() === f.name.toLowerCase()), yours: f }))],
      next: "Show the person both versions and ask which is right. To use yours, send just those again with replace_existing.",
    }),
    ...(unread.length && { could_not_read: unread }),
    still_missing: missingInfo(notesOf(after), after.outlets),
    see_it_in_korefi: page(origin),
  };
}

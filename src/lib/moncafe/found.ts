// What was read from a restaurant's files and website, put together with what KoreFi already has. Nothing here saves.
import { menuText, parseMenu, type MenuSection } from "./menuText";
import { SETUP_NOTES, type Found, type SetupNote } from "./setup";

type Notes = Record<SetupNote, string>;
export type Merged = {
  notes: Notes;
  /** Which notes have something new. */
  fresh: SetupNote[];
  /** Saved entries ("Latte: 2 shots") a file says something different about. The file's version is used, these aren't. */
  replaced: Partial<Record<SetupNote, string[]>>;
  /** Entries two of the files disagree about. The later file's version is used, these aren't. */
  twice: Partial<Record<SetupNote, string[]>>;
};

const linesOf = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
/** "Latte (12 oz): 2 shots" → "latte (12 oz)". */
const keyOf = (l: string) => (l.includes(":") ? l.slice(0, l.indexOf(":")).trim().toLowerCase() : "");

function joinMenus(a: string, b: string): string {
  const out: MenuSection[] = parseMenu(a);
  for (const s of parseMenu(b)) {
    const same = out.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
    if (!same) out.push(s);
    else same.items.push(...s.items.filter((i) => !same.items.some((x) => x.toLowerCase() === i.toLowerCase())));
  }
  return menuText(out);
}

export function mergeFound(saved: Notes, founds: Pick<Found, "notes">[]): Merged {
  const notes = { ...saved };
  const replaced: Merged["replaced"] = {};
  const twice: Merged["twice"] = {};
  for (const n of SETUP_NOTES) {
    const before = new Set(linesOf(saved[n]).map((l) => l.toLowerCase()));
    for (const found of founds) {
      const text = found.notes[n]?.trim();
      if (!text) continue;
      if (n === "about") notes.about ||= text;
      else if (n === "menu") notes.menu = notes.menu ? joinMenus(notes.menu, text) : text;
      else {
        const lines = linesOf(notes[n]);
        for (const l of linesOf(text)) {
          if (lines.some((x) => x.toLowerCase() === l.toLowerCase())) continue;
          // An opening checklist is tasks, not named entries: "9:00: unlock" and "9:00: lights" are two things to do.
          const at = n === "opening" || !keyOf(l) ? -1 : lines.findIndex((x) => keyOf(x) === keyOf(l));
          if (at < 0) {
            lines.push(l);
            continue;
          }
          (before.has(lines[at].toLowerCase()) ? (replaced[n] ??= []) : (twice[n] ??= [])).push(lines[at]);
          lines[at] = l;
        }
        notes[n] = lines.join("\n");
      }
    }
  }
  return { notes, fresh: SETUP_NOTES.filter((n) => notes[n] !== saved[n]), replaced, twice };
}

/** Outlets from several files, one of each, with the first hours given. */
export function joinOutlets(founds: Pick<Found, "outlets">[]): Found["outlets"] {
  const out: Found["outlets"] = [];
  for (const o of founds.flatMap((f) => f.outlets)) {
    const same = out.find((x) => x.name.toLowerCase() === o.name.toLowerCase());
    if (!same) out.push({ ...o });
    else if (!same.weekdays && !same.weekends) Object.assign(same, { weekdays: o.weekdays, weekends: o.weekends });
  }
  return out;
}

// The menu is saved as text the agents read, one line per section: "Coffee: latte, cold brew". These turn it into
// sections a person can scan and edit, and back.
export type MenuSection = { name: string; items: string[] };

/** One item per comma or line. A comma inside brackets belongs to the item: "Latte (hot, iced)". */
export const menuItems = (s: string) => s.split(/\n|,(?![^()\n]*\))/).map((x) => x.trim()).filter(Boolean);

export function parseMenu(menu: string): MenuSection[] {
  const out: MenuSection[] = [];
  let gathering = false;
  for (const line of menu.split("\n")) {
    if (!line.trim()) continue;
    const at = line.indexOf(":");
    const items = menuItems(line.slice(at + 1));
    const last = out.at(-1);
    if (at >= 0) {
      out.push({ name: line.slice(0, at).trim(), items });
      gathering = !items.length;
    }
    // Lines under a bare "Coffee:", or a plain list, belong together.
    else if (last && (gathering || !last.name)) last.items.push(...items);
    else out.push({ name: "", items });
  }
  return out;
}

export const menuText = (sections: MenuSection[]) =>
  sections
    .map((s) => ({ name: s.name.replace(/[:\s]+/g, " ").trim(), items: s.items.join(", ") }))
    .filter((s) => s.name || s.items)
    .map((s) => (s.name ? `${s.name}: ${s.items}`.trim() : s.items))
    .join("\n");

const REPEATS = /^(our |the )?(most (ordered|popular|loved)|popular|best ?-?sell|top (picks|sell)|featured|favou?rites|recommended|trending)/i;
/** Without sections like "Most ordered", when the items are all in their own sections too. */
export function withoutRepeats(sections: MenuSection[]): MenuSection[] {
  const rest = new Set(sections.filter((s) => !REPEATS.test(s.name)).flatMap((s) => s.items.map((i) => i.toLowerCase())));
  return sections.filter((s) => !REPEATS.test(s.name) || !s.items.every((i) => rest.has(i.toLowerCase())));
}

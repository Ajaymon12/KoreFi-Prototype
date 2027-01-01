// One change to a customer's My restaurant page: an outlet or a menu item, added or edited. Applied to what's saved at
// that moment, so two people changing different things don't undo each other. Shared by the page and its route.
import { FIELD_MAX, noteMax, type Knowledge, type OutletInfo } from "./knowledge";
import { menuItems, menuText, parseMenu } from "./menuText";
import { OUTLETS_MAX } from "./setup";
import { DAYS, parseDay, phoneText, shortHours, stateCode } from "./storeHours";
import { validTz } from "./time";

export type OutletDraft = { name: string; street: string; city: string; state: string; zip: string; phone: string; /** "": the restaurant's own. */ timezone: string; days: string[] };
/** `price` in dollars; null when it has none. */
export type MenuRow = { section: string; name: string; price: number | null };
/** `was`: what's being edited, by the name it had. Left out, it's new. */
export type RestaurantChange = { outlet: OutletDraft; was?: string } | { item: MenuRow; was?: MenuRow };
/** Something the person can put right. */
export class ChangeError extends Error {}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const text = (v: unknown, what: string) => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (t.length > FIELD_MAX) throw new ChangeError(`Keep the ${what} under ${FIELD_MAX} characters.`);
  return t;
};

export function changeOutlet(outlets: OutletInfo[], given: Partial<OutletDraft>, was?: string): OutletInfo[] {
  const name = text(given?.name, "name");
  if (!name) throw new ChangeError("Give the outlet a name.");
  const at = was === undefined ? -1 : outlets.findIndex((o) => o.name === was);
  if (was !== undefined && at < 0) throw new ChangeError(`${was} was renamed or removed by someone else. Reload the page to see the latest.`);
  if (outlets.some((o, i) => i !== at && same(o.name, name))) throw new ChangeError(`There's already an outlet called ${name}.`);
  if (at < 0 && outlets.length >= OUTLETS_MAX) throw new ChangeError(`KoreFi takes up to ${OUTLETS_MAX} outlets for now.`);
  const days = DAYS.map((day, i) => {
    const d = parseDay(text(given.days?.[i], `${day} hours`));
    if (d === null) throw new ChangeError(`Write ${day}'s hours like “11 AM–9 PM”, or “Closed”.`);
    return d;
  });
  const timezone = given.timezone || "";
  if (timezone && !validTz(timezone)) throw new ChangeError("Pick a time zone from the list.");
  const next: OutletInfo = {
    ...(outlets[at] ?? { managerId: "" }),
    name,
    ...shortHours(days),
    days,
    street: text(given.street, "address"),
    city: text(given.city, "city"),
    state: stateCode(text(given.state, "state")),
    zip: text(given.zip, "ZIP code"),
    phone: phoneText(text(given.phone, "phone number")),
    timezone,
  };
  return at < 0 ? [...outlets, next] : outlets.map((o, i) => (i === at ? next : o));
}

const OTHER = "Other";
/** "Burrito $10.69" → its name and price. A price inside the words ("half $110 or full $200") stays part of the name. */
export function menuRow(section: string, item: string): MenuRow {
  const m = /^([^$]*\S)\s+\$(\d+(?:\.\d{1,2})?)$/.exec(item);
  return { section: section || OTHER, name: m ? m[1] : item, price: m ? Number(m[2]) : null };
}
const itemText = ({ name, price }: MenuRow) => (price === null ? name : `${name} $${Number.isInteger(price) ? price : price.toFixed(2)}`);
export const menuRows = (menu: string) => parseMenu(menu).flatMap((s) => s.items.map((i) => menuRow(s.name, i)));

export function changeMenu(menu: string, given: Partial<MenuRow>, was?: MenuRow): string {
  const section = text(given?.section, "section").replace(/[:\s]+/g, " ").trim();
  const name = text(given?.name, "name");
  const price = given?.price ?? null;
  if (!name) throw new ChangeError("Give the item a name.");
  if (!section) throw new ChangeError("Pick a section, or name a new one.");
  if (menuItems(name).length !== 1) throw new ChangeError("Leave commas out of the name, or put that part in brackets: “Latte (hot, iced)”.");
  if (/\$\d+(\.\d+)?$/.test(name)) throw new ChangeError("Put the price in its own field.");
  if (price !== null && !(typeof price === "number" && Number.isFinite(price) && price >= 0 && price < 100_000)) throw new ChangeError("Write the price like 10.69, or leave it empty.");
  // Items above the first heading get one, so every item has a section from here on.
  const sections = parseMenu(menu).map((s) => ({ name: s.name || OTHER, items: [...s.items] }));
  const row: MenuRow = { section, name, price: price === null ? null : Math.round(price * 100) / 100 };
  let home = sections.find((s) => same(s.name, section));
  let at = -1;
  if (was) {
    const from = sections.find((s) => s.name === was.section && s.items.includes(itemText(was)));
    if (!from) throw new ChangeError(`${was.name} was changed by someone else. Reload the page to see the latest.`);
    at = from.items.indexOf(itemText(was));
    if (from === home || same(from.name, section)) home = from;
    else from.items.splice(at, 1);
    if (from !== home) at = -1;
  }
  if (home?.items.some((i, n) => n !== at && same(menuRow("", i).name, name))) throw new ChangeError(`${home.name} already has ${name}.`);
  if (!home) sections.push((home = { name: section, items: [] }));
  if (at < 0) home.items.push(itemText(row));
  else home.items[at] = itemText(row);
  const next = menuText(sections.filter((s) => s.items.length));
  if (next.length > noteMax("menu") && next.length > menu.length) throw new ChangeError(`Your menu is full: KoreFi keeps up to ${noteMax("menu").toLocaleString("en-US")} characters.`);
  return next;
}

/** What to save, and what to call it in the change log. */
export function applyChange(now: Pick<Knowledge, "outlets" | "menu">, c: RestaurantChange): Partial<Knowledge> {
  if ("outlet" in c) return { outlets: changeOutlet(now.outlets, c.outlet, c.was) };
  if ("item" in c) return { menu: changeMenu(now.menu, c.item, c.was) };
  throw new ChangeError("There was nothing to save.");
}

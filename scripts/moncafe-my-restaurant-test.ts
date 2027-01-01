// A customer's My restaurant: hours per day, and adding or editing one outlet or menu item. Made-up data, no network.
//   npx tsx scripts/moncafe-my-restaurant-test.ts
import type { OutletInfo } from "../src/lib/moncafe/knowledge";
import { changeMenu, changeOutlet, menuRows, type OutletDraft } from "../src/lib/moncafe/restaurantChange";
import { withOutlets } from "../src/lib/moncafe/server/setup";
import { withOrg } from "../src/lib/moncafe/server/org";
import { daysOf, hoursText, parseDay, phoneText, shortHours, stateCode, withHours } from "../src/lib/moncafe/storeHours";

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${pass ? "✓" : "✗"} ${name}${pass ? "" : `\n    got  ${JSON.stringify(got)}\n    want ${JSON.stringify(want)}`}`);
  if (!pass) failed++;
};
const error = (fn: () => unknown) => {
  try {
    fn();
    return "saved";
  } catch (e) {
    return (e as Error).message;
  }
};
const week = (wd: string, sat = wd, sun = sat) => [wd, wd, wd, wd, wd, sat, sun];

eq("hours as people type them", ["8am - 3am", "11:00-21:00", "10:30 AM–midnight", "noon to 11pm", "closed", "24 hours", "00:00-00:00", " "].map(parseDay), ["8 AM–3 AM", "11 AM–9 PM", "10:30 AM–12 AM", "12 PM–11 PM", "Closed", "Open 24 hours", "Open 24 hours", ""]);
eq("hours that can't be read", ["late", "8 AM", "25:00-26:00", "8 AM-1 PM-3 PM"].map(parseDay), [null, null, null, null]);
eq("the same every day", hoursText(week("11 AM–9 PM")), "Every day 11 AM–9 PM");
eq("days that differ are grouped", hoursText(["9 AM–5 PM", "9 AM–5 PM", "9 AM–5 PM", "9 AM–5 PM", "9 AM–2 AM", "9 AM–2 AM", "Closed"]), "Mon–Thu 9 AM–5 PM, Fri–Sat 9 AM–2 AM, Sun Closed");
eq("days not set are left out", hoursText(["", "", "", "", "", "9 AM–5 PM", ""]), "Sat 9 AM–5 PM");
eq("nothing set", hoursText(week("")), "");
eq("older fields filled only where they fit", [shortHours(week("9 AM–5 PM")), shortHours(week("8 AM–3 AM", "9 AM–5 PM")), shortHours(week("9 AM–5 PM", "Closed"))], [{ weekdays: "9 AM–5 PM", weekends: "9 AM–5 PM" }, { weekdays: "", weekends: "9 AM–5 PM" }, { weekdays: "9 AM–5 PM", weekends: "" }]);
eq("phone and state are tidied", [phoneText("3125550100"), phoneText("+1 312-555-0100"), phoneText("ext 4"), stateCode("illinois"), stateCode("wi"), stateCode("Kerala")], ["(312) 555-0100", "(312) 555-0100", "ext 4", "IL", "WI", "Kerala"]);

const old: OutletInfo = { name: "Elm St", weekdays: "9 AM–5 PM", weekends: "9 AM–5 PM", managerId: "m1" };
const draft = (p: Partial<OutletDraft>): OutletDraft => ({ name: "", street: "", city: "", state: "", zip: "", phone: "", timezone: "", days: week(""), ...p });
eq("an outlet from before shows its hours by day", daysOf(old), week("9 AM–5 PM"));
const added = changeOutlet([old], draft({ name: " Oak  Ave ", city: "Chicago", state: "il", phone: "3125550100", days: week("8am-3am", "8am-3am", "11am-11pm") }));
eq("adding keeps the others and tidies the new one", [added[0], added[1].name, added[1].state, added[1].phone, hoursText(added[1].days!)], [old, "Oak Ave", "IL", "(312) 555-0100", "Mon–Sat 8 AM–3 AM, Sun 11 AM–11 PM"]);
const kept = changeOutlet([{ ...old, reportName: "Elm" }], draft({ name: "Elm Street", days: week("9 AM–5 PM") }), "Elm St")[0];
eq("editing keeps its manager and report name", [kept.name, kept.managerId, kept.reportName], ["Elm Street", "m1", "Elm"]);
eq("mistakes are explained", [
  error(() => changeOutlet([old], draft({}))),
  error(() => changeOutlet([old], draft({ name: "elm st" }))),
  error(() => changeOutlet([old], draft({ name: "Gone" }), "Gone")),
  error(() => changeOutlet([old], draft({ name: "New", days: ["", "", "late", "", "", "", ""] }))),
], ["Give the outlet a name.", "There's already an outlet called elm st.", "Gone was renamed or removed by someone else. Reload the page to see the latest.", "Write Wednesday's hours like “11 AM–9 PM”, or “Closed”."]);
eq("setup saving unchanged hours keeps the hours by day", withHours(added[1], { weekdays: "", weekends: "" }).days, added[1].days);
eq("setup changing weekdays leaves the weekend", withHours(added[1], { weekdays: "9 AM–5 PM", weekends: "" }).days, week("9 AM–5 PM", "8 AM–3 AM", "11 AM–11 PM"));
eq("reading a file doesn't overwrite hours by day", withOrg({ id: "x", name: "X" }, () => withOutlets([added[1]], [{ name: "Oak Ave", weekdays: "1 PM–2 PM", weekends: "" }]))[0].days, added[1].days);

const MENU = "Mains: Taco $3.89, Bowl (rice, beans) $10, Tray half $110 or full $200\nDrinks: Water";
eq("menu items and prices", menuRows(MENU), [{ section: "Mains", name: "Taco", price: 3.89 }, { section: "Mains", name: "Bowl (rice, beans)", price: 10 }, { section: "Mains", name: "Tray half $110 or full $200", price: null }, { section: "Drinks", name: "Water", price: null }]);
eq("a new price changes only that item", changeMenu(MENU, { section: "Mains", name: "Taco", price: 4.5 }, menuRows(MENU)[0]), MENU.replace("$3.89", "$4.50"));
eq("adding to a section, and to a new one", [changeMenu(MENU, { section: "drinks", name: "Tea", price: 2 }), changeMenu(MENU, { section: "Desserts", name: "Churro", price: 4.99 })], [`${MENU}, Tea $2`, `${MENU}\nDesserts: Churro $4.99`]);
eq("moving the last item out drops the empty section", changeMenu(MENU, { section: "Mains", name: "Water", price: null }, menuRows(MENU)[3]), `${MENU.split("\n")[0]}, Water`);
eq("menu mistakes are explained", [
  error(() => changeMenu(MENU, { section: "Mains", name: "taco", price: 1 })),
  error(() => changeMenu(MENU, { section: "Mains", name: "Rice, beans", price: 1 })),
  error(() => changeMenu(MENU, { section: "Mains", name: "Taco", price: 1 }, { section: "Mains", name: "Taco", price: 9 })),
  error(() => changeMenu(MENU, { section: "", name: "Soup", price: 1 })),
], ["Mains already has taco.", "Leave commas out of the name, or put that part in brackets: “Latte (hot, iced)”.", "Taco was changed by someone else. Reload the page to see the latest.", "Pick a section, or name a new one."]);

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);

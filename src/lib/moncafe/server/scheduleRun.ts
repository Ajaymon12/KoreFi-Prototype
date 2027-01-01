// Building next week's schedule when someone asks for it in a chat: runs the Schedule generation agent, as its Run
// button does. Only a week that isn't there yet: building one again would start its invites over. Server only.
import { DAY, isoDay, lastWeekMonday, weekLabel } from "../time";
import { skillFlow } from "./agents";
import type { Store } from "./cover";
import { db } from "./db";
import { runFlow, type ConnectionRow, type FlowRow } from "./engine";
import { readStore } from "./invites";
import { isDemoOrg } from "./org";
import { SetupError } from "./setupError";

/** `staffList`: there's a staff list to build it from. */
export type ToBuild = { week: string; label: string; staffList: boolean };

const nextWeek = (now: Date) => isoDay(lastWeekMonday(now) + 14 * DAY);
const labelOf = (week: string) => weekLabel(Date.parse(`${week}T00:00:00Z`));

/** Whether the agent has a sheet to read staff from: the one picked in its step, or one it would pick by name. */
async function hasStaffList(): Promise<boolean> {
  const sheets = await db.select<ConnectionRow>("mc_connections", { select: "id,name", piece: "eq.google-sheets" });
  if (sheets.some((s) => /staff|team|employee/i.test(s.name))) return true;
  if (!sheets.length) return false;
  const [f] = await db.select<FlowRow>("mc_flows", { select: "definition", "state->>skillId": "eq.schedule", limit: "1" });
  const auth = f?.definition.trigger.nextAction?.settings.input.auth;
  return sheets.some((s) => s.id === auth);
}

/** Next week, if it still has to be built and this restaurant has the agent. Reads only. */
export async function toBuild(now = new Date(), store?: Store): Promise<ToBuild | null> {
  if (!isDemoOrg()) return null;
  const week = nextWeek(now);
  if ((store ?? (await readStore())).weeks[week]) return null;
  return { week, label: labelOf(week), staffList: await hasStaffList() };
}

export const NO_STAFF_LIST = "Users and access says who works here, but not each person’s job, days and hours, and a schedule needs those. Someone with admin access can connect a Google Sheet with them, named “Staff”, under Integrations in the full workspace.";

/** Runs the agent and says how the week came out, at these outlets (empty: all). Staff aren't messaged by it. */
export async function buildNow(week: string, outlets: string[] = [], now = new Date()): Promise<string> {
  if (week !== nextWeek(now)) throw new SetupError("That week can’t be built any more. Ask me to build next week instead.");
  const plan = await toBuild(now);
  if (!plan) return isDemoOrg() ? `${labelOf(week)} is already built. You’ll find it in Shifts.` : "The Schedule agent isn’t set up for your restaurant yet.";
  if (!plan.staffList) throw new SetupError(NO_STAFF_LIST);
  const flow = await skillFlow("schedule");
  if (!flow) throw new SetupError("The Schedule agent isn’t set up yet.");
  const run = await runFlow(flow, "manual");
  // The week is kept before the summary is sent, so it can be there although a later step failed.
  const built = (await readStore()).weeks[week];
  if (!built) throw new SetupError(`The Schedule agent couldn’t finish. ${run.error ?? "Try again in a minute."}`);
  const mine = built.shifts.filter((s) => !outlets.length || outlets.includes(s.outlet));
  const open = mine.filter((s) => !s.person).length;
  return [
    `${built.weekLabel} is built. ${open ? `${mine.length - open} of ${mine.length} shifts are filled, and ${open} ${open === 1 ? "has" : "have"} nobody.` : `All ${mine.length} shifts are filled.`} Staff haven’t been messaged yet.`,
    ...(run.error ? [`One step after that didn’t finish. ${run.error}`] : []),
  ].join("\n");
}

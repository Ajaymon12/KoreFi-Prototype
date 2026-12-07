// The staff played by Telegram bots in the schedule demo (Integrations › Telegram). Each replies by itself. Their names
// are in the generated Staff sheet (scripts/moncafe-staff.ts).
export const DEMO_STAFF = [
  { id: "nora", name: "Nora Kim", does: "Accepts, and covers when asked" },
  { id: "tessa", name: "Tessa Boyd", does: "Accepts, then cancels one shift" },
  { id: "leo", name: "Leo Grant", does: "Says they aren't available" },
  { id: "omar", name: "Omar Hayes", does: "Replies only after a reminder, asks for a day off and to swap a shift, never answers cover requests" },
] as const;
export type DemoStaffId = (typeof DEMO_STAFF)[number]["id"];

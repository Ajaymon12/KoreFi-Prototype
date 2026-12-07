import { timeText } from "@/lib/moncafe/knowledge";

export const dayName = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
export const shiftTimes = (s: { start: number; end: number }) => `${timeText(s.start)}–${timeText(s.end)}`;

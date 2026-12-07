// The staff schedule in KoreFi's chat: which messages are about it, and what the dashboard beside it shows.
import type { ScheduleFilter } from "./server/scheduleChat";

export const SCHEDULE_DASH = "dash-schedule";

/** A new chat's first message that's about the staff schedule. In the schedule's own chat, every message is. */
export const isScheduleAsk = (q: string) => /\b(shifts?|rota|staff schedule|no[- ]shows?|clock(?:ed)?[- ]?ins?|time off|day off)\b|\bwho(?:'s|’s| is| are| was| worked| works)\b.*\b(work|works|worked|working|off|sick|on)\b|\b(?:cover|swap)\s+(?:for\s+)?[A-Z]|\b(?:is|called in) sick\b|\bcan(?:'|’)?t work\b|\binvite (?:the )?staff\b/i.test(q);

/** The chat's view of the dashboard is kept as text (AgentsProvider's canvasView). */
export function scheduleFilter(view?: string | null): ScheduleFilter {
  try {
    return view?.startsWith("{") ? (JSON.parse(view) as ScheduleFilter) : {};
  } catch {
    return {};
  }
}

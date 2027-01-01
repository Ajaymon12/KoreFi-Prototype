import { handler } from "@/lib/moncafe/server/http";
import { lastWeekMonday, DAY } from "@/lib/moncafe/time";
import { GAPS, MOST_WEEKS, WEEKS_BACK, payoutWeeks, type Gap } from "@/lib/moncafe/server/payouts";

export const dynamic = "force-dynamic";

const monday = (s: string | null) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s ?? "") ? Date.parse(`${s}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).getUTCDay() === 1 ? t : null;
};

/** The Payout check dashboard for some weeks. `from`, `to`: the first and last week's Monday. `app`, `outlet`: may repeat; none means all. */
export const GET = handler(async (req) => {
  const q = new URL(req.url).searchParams;
  const [from, to] = [monday(q.get("from")), monday(q.get("to"))];
  const last = lastWeekMonday();
  if (from === null || to === null || to < from || to > last + 7 * DAY || from < last - WEEKS_BACK * 7 * DAY || (to - from) / (7 * DAY) >= MOST_WEEKS)
    return Response.json({ error: `Pick up to ${MOST_WEEKS} weeks by their Mondays, none in the future or more than ${WEEKS_BACK} weeks back.` }, { status: 400 });
  const gap = GAPS.find((g): g is Gap => g === q.get("gap"));
  return Response.json(payoutWeeks({ from: q.get("from")!, to: q.get("to")!, apps: q.getAll("app"), outlets: q.getAll("outlet"), gap }));
});

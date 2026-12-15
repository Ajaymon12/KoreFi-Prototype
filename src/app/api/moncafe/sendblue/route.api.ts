import { handler } from "@/lib/moncafe/server/http";
import { sendblueConfigured } from "@/lib/moncafe/server/sendblue";
import { phoneView } from "@/lib/moncafe/server/phoneView";

export const dynamic = "force-dynamic";

/** Integrations → Sendblue. */
export const GET = handler(async () => Response.json(await phoneView("sendblue", sendblueConfigured(), (sendblueConfigured() && process.env.SENDBLUE_FROM_NUMBER) || "")));

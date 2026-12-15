import { handler } from "@/lib/moncafe/server/http";
import { phoneView } from "@/lib/moncafe/server/phoneView";
import { whatsappConfigured } from "@/lib/moncafe/server/twilio";

export const dynamic = "force-dynamic";

/** Integrations → WhatsApp. */
export const GET = handler(async () => Response.json(await phoneView("whatsapp", whatsappConfigured(), (whatsappConfigured() ? (process.env.TWILIO_WHATSAPP_FROM ?? "") : "").replace(/^whatsapp:/, ""))));

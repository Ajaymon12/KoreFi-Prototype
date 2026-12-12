import { handler } from "@/lib/moncafe/server/http";
import { readStore } from "@/lib/moncafe/server/invites";
import { whatsappConfigured } from "@/lib/moncafe/server/twilio";

export const dynamic = "force-dynamic";

export type WhatsAppView = { ready: boolean; number: string; manager: string | null; staff: { name: string; phone: string }[] };

/** Integrations → WhatsApp. Only the last four digits of anyone's phone leave the server. */
export const GET = handler(async () => {
  const { wa, members } = await readStore();
  const hide = (phone: number) => `•••• ${String(phone).slice(-4)}`;
  const view: WhatsAppView = {
    ready: whatsappConfigured(),
    number: (process.env.TWILIO_WHATSAPP_FROM ?? "").replace(/^whatsapp:/, ""),
    manager: wa?.manager ? hide(wa.manager) : null,
    staff: Object.entries(members)
      .filter(([, id]) => wa?.ids.includes(id))
      .map(([name, id]) => ({ name, phone: hide(id) })),
  };
  return Response.json(view);
});

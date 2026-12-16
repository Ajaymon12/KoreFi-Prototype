// Staff and managers on their own phone numbers: Sendblue or Twilio's WhatsApp, whichever they last wrote from.
// The conversation itself is the same for both (server/whatsapp).

import type { Store } from "./cover";
import { sendSendblue } from "./sendblue";
import { sendWhatsApp, whatsappConfigured } from "./twilio";
import type { Send } from "./whatsapp";

export const sendToPhone =
  (store: Store): Send =>
  (phone, body) =>
    store.wa?.sendblue?.includes(phone) || !whatsappConfigured() ? sendSendblue(phone, body) : sendWhatsApp(phone, body);

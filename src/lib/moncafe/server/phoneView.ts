// What Integrations shows for a phone channel. Only the last four digits of anyone's phone leave the server.

import { readStore } from "./invites";

export type PhoneView = { ready: boolean; number: string; manager: string | null; staff: { name: string; phone: string }[] };

export async function phoneView(channel: "whatsapp" | "sendblue", ready: boolean, number: string): Promise<PhoneView> {
  const { wa, members } = await readStore();
  const here = (phone: number) => !!wa?.ids.includes(phone) && !!wa.sendblue?.includes(phone) === (channel === "sendblue");
  const hide = (phone: number) => `•••• ${String(phone).slice(-4)}`;
  return {
    ready,
    number,
    manager: wa?.manager && here(wa.manager) ? hide(wa.manager) : null,
    staff: Object.entries(members)
      .filter(([, id]) => here(id))
      .map(([name, id]) => ({ name, phone: hide(id) })),
  };
}

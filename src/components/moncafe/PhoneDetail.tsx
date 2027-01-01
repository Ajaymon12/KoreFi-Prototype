// Integrations → WhatsApp and Sendblue, Mon' Cafe only. Their keys are in .env.local, so there's nothing to fill in
// here; people connect themselves by messaging the number, and this lists who has.
import { ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { mc, useMc } from "@/lib/moncafe/client";
import { SendblueMark, SetupNotice, WhatsAppMark } from "./parts";

const CHANNELS = {
  whatsapp: {
    name: "WhatsApp",
    Mark: WhatsAppMark,
    load: () => mc.whatsapp(),
    line: "Twilio test number",
    env: "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_WHATSAPP_FROM",
    join: (number: string) => `From WhatsApp, send the join code shown in Twilio to ${number}.`,
    note: "This is a free trial for testing: phones rejoin every 3 days, and messages are limited.",
  },
  sendblue: {
    name: "Sendblue",
    Mark: SendblueMark,
    load: () => mc.sendblue(),
    line: "Sendblue number",
    env: "SENDBLUE_API_KEY_ID, SENDBLUE_API_SECRET_KEY and SENDBLUE_FROM_NUMBER",
    join: (number: string) => `Add the phone as a contact in Sendblue, then text ${number} once from it.`,
    note: "Messages arrive as iMessage, or SMS on other phones. The free plan allows 10 contacts. Text only: voice notes aren't read.",
  },
};

export function PhoneDetail({ channel, onBack }: { channel: keyof typeof CHANNELS; onBack: () => void }) {
  const c = CHANNELS[channel];
  const wa = useMc(c.load);
  const d = wa.data;

  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pt-4 pb-14 sm:px-8">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-body-md">
        <button type="button" onClick={onBack} className="rounded-small text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
          Integrations
        </button>
        <ChevronRight className="size-3.5 text-(--color-text-tertiary)" aria-hidden />
        <span className="text-(--color-text-primary)">{c.name}</span>
      </nav>

      <header className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <c.Mark size={64} />
          <h2 className="mt-4 text-page-title font-medium text-(--color-text-primary)">{c.name}</h2>
          <p className="mt-1 text-body-lg text-(--color-text-secondary)">Staff and managers get their schedule messages privately, and answer with a number.</p>
        </div>
        {d?.ready && (
          <span className="inline-flex items-center gap-1.5 text-body-md text-(--color-text-success)">
            <span className="size-1.5 rounded-circle bg-(--color-success-default)" />
            {c.line} {d.number}
          </span>
        )}
      </header>

      {wa.error && <SetupNotice className="mt-8" error={wa.error.message} />}
      {d && !d.ready && <p className="mt-8 text-body-md text-(--color-text-secondary)">Add {c.env} to .env.local, then restart npm run dev.</p>}

      {d?.ready && (
        <>
          <section className="mt-10 text-body-md text-(--color-text-secondary)">
            <h3 className="font-medium text-(--color-text-primary)">Connect a phone</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>{c.join(d.number)}</li>
              <li>A manager then sends “manager”. Staff send “I’m” and their name on the schedule, like “I’m Nina Cruz”.</li>
              <li>The manager sends “invite” to send out the week.</li>
            </ol>
            <p className="mt-3">{c.note}</p>
          </section>

          <section className="mt-10">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-body-md font-medium text-(--color-text-primary)">Who&apos;s connected</h3>
              <Button type="secondary" size="small" iconLeft={<RefreshCw className="size-4" aria-hidden />} onClick={wa.reload}>
                Refresh
              </Button>
            </div>
            {!d.manager && !d.staff.length ? (
              <p className="mt-3 text-body-md text-(--color-text-secondary)">Nobody yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-(--color-border-default) rounded-large border border-(--color-border-default) text-body-md">
                {[...(d.manager ? [{ name: "Manager", phone: d.manager }] : []), ...d.staff].map((p) => (
                  <li key={p.name} className="flex justify-between gap-4 px-4 py-3">
                    <span className="text-(--color-text-primary)">{p.name}</span>
                    <span className="tabular-nums text-(--color-text-secondary)">{p.phone}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

"use client";
// Settings → Claude: connect your own Claude to KoreFi (api/mcp), and disconnect it. Each person sees only their own.
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { mc, useMc, useMe, useTimezone } from "@/lib/moncafe/client";
import { SetupNotice } from "./parts";
import { heading, link, rows, SettingRow } from "./SectionPage";

export function ClaudePanel({ say }: { say: (text: string) => void }) {
  const me = useMe();
  const tz = useTimezone();
  const links = useMc(() => mc.claudeLinks(), "", "claude");
  const [copied, setCopied] = useState(false);
  if (links.error) return <SetupNotice error={links.error.message} />;
  if (!me || !links.data) return <Skeleton className="h-60 w-full" />;
  if (!me.gate) return <p className="rounded-large bg-(--color-neutral-lightest) px-4 py-3 text-body-md text-(--color-text-secondary)">Claude can&apos;t reach KoreFi on this computer. Open Settings on your shared KoreFi link to connect it.</p>;

  const url = `${window.location.origin}/api/mcp`;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
  const disconnect = async (id: string) => {
    try {
      await mc.removeClaudeLink(id);
      say("Claude is disconnected");
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
    links.reload();
  };
  return (
    <div className="space-y-8 text-body-md text-(--color-text-primary)">
      <section>
        <h3 className={heading}>Connect your Claude</h3>
        <ol className="list-decimal space-y-3 pl-5">
          <li>
            Copy this address.
            <span className="mt-2 flex items-center gap-2 rounded-large bg-(--color-neutral-lightest) py-2 pr-2 pl-4">
              <span className="min-w-0 flex-1 break-all">{url}</span>
              <Button variant="secondary" size="sm" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => say("Couldn't copy. Select the address instead."))}>
                {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </span>
          </li>
          <li>
            Open{" "}
            <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className={link}>
              connectors in Claude
            </a>
            , add a custom connector and paste it.
          </li>
          <li>Sign in to KoreFi when Claude asks, then press Allow.</li>
          <li>In a chat, turn KoreFi on and ask, for example, “Duplicate Chargeback recovery and run the copy on Fridays at 5 PM”.</li>
        </ol>
        <p className="mt-4 text-body-sm text-(--color-text-secondary)">{me.role === "viewer" ? "You can look but not change things, so your Claude can too. " : "Claude can create and change drafts, connect a Google Sheet, and send a feature request when KoreFi can't do something. "}Running and publishing stay in KoreFi.</p>
      </section>
      {links.data.length > 0 && (
        <section>
          <h3 className={heading}>Connected</h3>
          <ul className={rows}>
            {links.data.map((l) => (
              <SettingRow key={l.id} label="Claude" hint={`Connected ${day(l.connectedAt)}`}>
                <Button variant="secondary" size="sm" aria-label={`Disconnect Claude, connected ${day(l.connectedAt)}`} onClick={() => void disconnect(l.id)}>
                  Disconnect
                </Button>
              </SettingRow>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

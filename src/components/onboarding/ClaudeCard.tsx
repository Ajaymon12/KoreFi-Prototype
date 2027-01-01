"use client";
// "Add with Claude" in setup: connect their own Claude (api/mcp), give it a message that tells it what to look for, and
// watch what it adds come in. What it may do is in server/claude/tools; /connect is where they say yes.
import { useEffect, useEffectEvent, useState } from "react";
import { Check, Copy } from "lucide-react";
import { mc, useMc } from "@/lib/moncafe/client";
import { addedSince, foundText } from "@/lib/moncafe/found";
import type { Me } from "@/lib/moncafe/people";
import type { SetupView } from "@/lib/moncafe/setup";
import { cn } from "@/lib/utils";
import { plainCard as card, plainInline, plainPrimary, plainSecondary, plainText } from "./PlainPage";
import { Done } from "./SetupCards";

const MESSAGE = `Help me set up my restaurant in KoreFi.

Look through what I've shared with you: this chat, my projects and any connected apps like Google Drive. Find our outlets and opening hours, menu, recipes, suppliers, how-tos and rules for staff, and opening checklist.

Show me what you found and where. When I say yes, add it to KoreFi. Don't guess anything that isn't there, and leave out passwords, pay and staff's personal details.`;

const EVERY = 5000;
/** Left open and forgotten, it stops asking. */
const FOR = 30 * 60_000;

export function ClaudeCard({ view, setView, me, onClose }: { view: SetupView; setView: (v: SetupView) => void; me: Me; onClose: () => void }) {
  const links = useMc(() => mc.claudeLinks());
  const [before] = useState(view);
  const [error, setError] = useState("");
  const look = useEffectEvent(() => {
    if (document.hidden) return;
    links.reload();
    void mc.setup().then(setView, () => {});
  });
  useEffect(() => {
    const until = Date.now() + FOR;
    const t = setInterval(() => (Date.now() > until ? clearInterval(t) : look()), EVERY);
    // They come back from Claude's tab: no waiting for the next turn.
    const back = () => look();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);

  if (!me.gate) return <p className={cn(card, "w-full p-4 sm:p-5")}>Claude can&apos;t reach KoreFi on this computer. Open your shared KoreFi link to connect it.</p>;
  const connected = !!links.data?.length;
  const news = addedSince(before, view);
  const added = foundText(news) || (news.notes.about ? "a description of your restaurant" : "");
  const local = /^(localhost|127\.)/.test(window.location.hostname);
  const disconnect = async () => {
    setError("");
    for (const l of links.data ?? []) await mc.removeClaudeLink(l.id).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    links.reload();
  };
  return (
    <div className={cn(card, "flex w-full flex-col gap-6 p-4 sm:p-5")}>
      {connected ? (
        <div className="flex items-start justify-between gap-4">
          <Done>Your Claude is connected</Done>
          <button type="button" onClick={() => void disconnect()} className={plainText}>Disconnect</button>
        </div>
      ) : (
        <section className="flex flex-col gap-3">
          <h2 className="font-medium">1. Connect your Claude</h2>
          <Copyable text={`${window.location.origin}/api/mcp`} label="Copy address" />
          <p className="text-(--color-text-secondary)">
            Open <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer" className="text-(--color-text-clickable) hover:underline">connectors in Claude</a>, add a custom connector and paste this address. Then press Allow when KoreFi asks.
          </p>
          {local && <p className="text-(--color-text-danger)">Claude&apos;s website can&apos;t reach this local link. Open KoreFi on its shared link to connect.</p>}
        </section>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="font-medium">{connected ? "Send this to Claude" : "2. Send this to Claude"}</h2>
        <Copyable text={MESSAGE} label="Copy message" />
        <p className="text-(--color-text-secondary)">You can attach files to it in Claude too.</p>
      </section>
      <div role="status">{added ? <Done>{`Added by Claude: ${added}`}</Done> : connected ? <p className="text-(--color-text-secondary)">What Claude adds will show up here.</p> : null}</div>
      {error && <p role="alert" className="text-(--color-text-danger)">{error}</p>}
      <button type="button" onClick={onClose} className={added ? plainPrimary : cn(plainText, "self-center")}>{added ? "Done" : "Not now"}</button>
    </div>
  );
}

function Copyable({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  return (
    <div className="flex flex-col items-start gap-3 rounded-medium bg-[#f7f5f3] p-3 dark:bg-white/5">
      <p className="max-h-52 w-full overflow-y-auto break-words whitespace-pre-line">{text}</p>
      <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("failed"))} className={cn(plainSecondary, plainInline)}>
        {state === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        {state === "copied" ? "Copied" : state === "failed" ? "Select the text to copy it" : label}
      </button>
    </div>
  );
}

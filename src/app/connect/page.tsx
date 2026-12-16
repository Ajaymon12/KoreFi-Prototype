"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { AuthFrame } from "@/components/onboarding/AuthFrame";
import { DotField } from "@/components/onboarding/DotField";
import { useMe } from "@/lib/moncafe/client";

// Where Claude sends someone to connect it to KoreFi (lib/moncafe/server/claude/auth). They're signed in by now: the
// site gate sends them to /access first and back. Saying yes lets their Claude do what the two lists say, as them.

const asked = () => Object.fromEntries(new URLSearchParams(window.location.search));
async function answer(body: Record<string, unknown>): Promise<{ next?: string; error?: string }> {
  const res = await fetch("/api/oauth/authorize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...asked(), ...body }) }).catch(() => null);
  if (!res) return { error: "Couldn't reach the server." };
  const data = (await res.json().catch(() => null)) as { next?: string; error?: string } | null;
  return res.ok && data ? data : { error: data?.error ?? "Claude can only connect on the shared KoreFi link." };
}

export default function Connect() {
  const me = useMe();
  const [state, setState] = useState<"checking" | "ask" | "leaving" | "bad">("checking");
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void answer({ check: true }).then((r) => {
      if (!alive) return;
      setError(r.error ?? "");
      setState(r.error ? "bad" : "ask");
    });
    return () => {
      alive = false;
    };
  }, []);
  const choose = async (allow: boolean) => {
    setState("leaving");
    const r = await answer({ allow });
    if (r.next) return window.location.assign(r.next);
    setError(r.error ?? "That didn't work. Start again from Claude.");
    setState("bad");
  };
  const viewer = me?.role === "viewer";
  // A new restaurant has no workflows yet, so its Claude can't do anything with them (server/claude/tools).
  const workflows = me?.org.id === "moncafe";

  return (
    <AuthFrame backdrop={<DotField />} right={<span />}>
      <div className="w-full max-w-[455px] rounded-large border border-(--color-border-default) bg-(--color-background-secondary) px-6 py-10 sm:px-8">
        <h1 className="text-page-title text-(--color-text-primary)">Connect Claude to KoreFi?</h1>
        {state === "bad" ? (
          <p role="alert" className="mt-3 text-body-md text-(--color-text-danger)">
            {error}
          </p>
        ) : (
          <>
            <p className="mt-2 text-body-md text-(--color-text-secondary)">{me?.gate ? `You're signed in as ${me.name} (${me.email}).` : "Checking who you are…"}</p>
            <div className="mt-6 space-y-5 text-body-md text-(--color-text-primary)">
              <section>
                <h2 className="font-medium">Your Claude will be able to</h2>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-(--color-text-secondary)">
                  <li>See what KoreFi knows about your restaurant, like its menu, recipes and suppliers</li>
                  {!viewer && <li>Add to it, under your name in the activity log</li>}
                  {workflows && <li>See the workflows and their settings, including the messages they send</li>}
                  {workflows && !viewer && <li>Create and duplicate workflows, switched off</li>}
                  {workflows && !viewer && <li>Change workflow drafts, under your name in the activity log</li>}
                  {workflows && !viewer && <li>Connect Google Sheets you give it a link to</li>}
                  {!viewer && <li>Send feature requests to KoreFi&apos;s team</li>}
                </ul>
              </section>
              <section>
                <h2 className="font-medium">It can&apos;t</h2>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-(--color-text-secondary)">
                  {workflows ? <li>Run, publish or delete a workflow</li> : <li>Remove anything from KoreFi</li>}
                  <li>Message your staff, managers or suppliers</li>
                  <li>See passwords, keys or who has access</li>
                </ul>
              </section>
            </div>
            <p className="mt-5 text-body-sm text-(--color-text-secondary)">Only allow this if you just started it in Claude. You can disconnect it in {workflows ? "Settings" : "KoreFi, under Add with Claude,"} at any time.</p>
            <div className="mt-6 flex flex-col gap-2">
              <Button type="primary" size="medium" block disabled={state !== "ask" || !me} onClick={() => void choose(true)}>
                {state === "leaving" ? "Going back to Claude…" : "Allow"}
              </Button>
              <Button type="text" size="medium" block disabled={state !== "ask"} onClick={() => void choose(false)}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </div>
    </AuthFrame>
  );
}

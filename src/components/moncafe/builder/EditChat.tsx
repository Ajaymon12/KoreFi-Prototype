"use client";
// "Change with Kori", beside the canvas: the owner says what to change in plain words, and KoreFi comes back with the
// changed steps (server/flowChat). The list of changes is worked out from the steps themselves (lib/moncafe/flowEdit).
// Nothing is saved until Apply, which goes through the builder's own save; Undo puts the steps back.
import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader, Undo2, X } from "lucide-react";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { KoriMark } from "@/components/mvp3/KoriMark";
import { mc } from "@/lib/moncafe/client";
import { stepChanges, type FieldChange, type StepChange } from "@/lib/moncafe/flowEdit";
import type { Step } from "@/lib/moncafe/pieces";
import { plainRefs } from "./Readable";

/** A proposal: the steps it was made from and the steps it would leave. */
type Proposal = { before: Step[]; after: Step[]; status: "open" | "applied" | "discarded" | "replaced" | "undone" };
type Message = { role: "user" | "assistant"; text: string; error?: boolean; proposal?: Proposal };

/** Kept while the page is open, so switching tabs doesn't lose the conversation. */
const kept = new Map<string, Message[]>();

const same = (a: Step[], b: Step[]) => JSON.stringify(a) === JSON.stringify(b);
const IDEAS = ["Make the message shorter", "Run it every Friday at 5 PM", "Ask me before it sends anything"];

export function EditChat({ flowId, steps, hidden, onApply, onClose }: { flowId: string; steps: Step[]; /** A step's settings are open in its place. */ hidden: boolean; onApply: (steps: Step[]) => void; onClose: () => void }) {
  const [messages, setMessages] = useState<Message[]>(() => kept.get(flowId) ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => void kept.set(flowId, messages), [flowId, messages]);
  useEffect(() => {
    // In braces: newer Chrome returns a promise here, which React would take for a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, hidden]);
  useEffect(() => {
    if (!hidden) box.current?.focus();
  }, [hidden]);

  const mark = (p: Proposal, status: Proposal["status"]) => setMessages((l) => l.map((m) => (m.proposal === p ? { ...m, proposal: { ...p, status } } : m)));

  const send = async (said: string) => {
    const q = said.trim();
    if (!q || busy) return;
    const history = messages.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t }));
    // Not applied yet and still fits: "a bit shorter" carries on from it, and the new list covers both.
    const open = messages.find((m) => m.proposal?.status === "open" && same(m.proposal.before, steps))?.proposal;
    setMessages((l) => [...l, { role: "user", text: q }]);
    setText("");
    setBusy(true);
    try {
      const r = await mc.editFlow(flowId, q, history, open?.after ?? steps);
      const changed = r.steps && !same(r.steps, steps) ? r.steps : null;
      setMessages((l) => [
        ...(r.steps ? l.map((m) => (m.proposal?.status === "open" ? { ...m, proposal: { ...m.proposal, status: "replaced" as const } } : m)) : l),
        { role: "assistant", text: r.text, ...(changed && { proposal: { before: steps, after: changed, status: "open" as const } }) },
      ]);
    } catch (e) {
      setMessages((l) => [...l, { role: "assistant", error: true, text: `That didn't work, and nothing was changed. ${e instanceof Error ? e.message : String(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside aria-label="Change this agent with Kori" hidden={hidden} className="flex h-full w-[400px] max-w-full shrink-0 flex-col border-l border-(--color-border-default) bg-(--color-background-secondary) [&[hidden]]:hidden">
      <header className="flex items-center gap-2 border-b border-(--color-border-default) py-3 pr-3 pl-4">
        <KoriMark size={28} />
        <div className="min-w-0 flex-1">
          <h2 className="text-body-md leading-tight font-medium text-(--color-text-primary)">Kori</h2>
          <p className="text-body-sm leading-tight text-(--color-text-secondary)">Changes to this agent</p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close chat" onClick={onClose}>
          <X className="size-4" aria-hidden />
        </Button>
      </header>

      <div aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!messages.length && (
          <div className="space-y-3">
            <p className="text-body-md text-(--color-text-secondary)">Say what to change in this agent. You&apos;ll see each change before it&apos;s saved.</p>
            <div className="flex flex-col items-start gap-2">
              {IDEAS.map((i) => (
                <Button key={i} variant="outline" size="sm" onClick={() => void send(i)}>
                  {i}
                </Button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <p key={i} className="ml-auto w-fit max-w-[85%] rounded-large bg-(--color-neutral-lightest) px-3 py-2 text-body-md whitespace-pre-line text-(--color-text-primary)">{m.text}</p>
          ) : (
            <div key={i} className="space-y-3">
              <p className={m.error ? "text-body-md text-(--color-text-danger)" : "text-body-md whitespace-pre-line text-(--color-text-primary)"}>{m.text}</p>
              {/* From the steps, not the AI's words: it can say it changed something when it didn't. */}
              {!m.proposal && !m.error && <p className="text-body-sm text-(--color-text-tertiary)">No changes to the steps.</p>}
              {m.proposal && (
                <ProposalCard
                  proposal={m.proposal}
                  steps={steps}
                  busy={busy}
                  onApply={(p) => (onApply(p.after), mark(p, "applied"))}
                  onDiscard={(p) => mark(p, "discarded")}
                  onUndo={(p) => (onApply(p.before), mark(p, "undone"))}
                />
              )}
            </div>
          ),
        )}
        {busy && (
          <p className="flex items-center gap-2 text-body-md text-(--color-text-secondary)">
            <Loader className="size-4 animate-spin" aria-hidden /> Working out the change…
          </p>
        )}
        <div ref={end} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
        className="m-3 flex items-end gap-2 rounded-large border border-(--color-border-default) p-2 focus-within:border-(--color-focus-primary)"
      >
        <textarea
          ref={box}
          rows={2}
          value={text}
          maxLength={2000}
          aria-label="What to change"
          placeholder="What should change?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void send(text);
          }}
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1.5 py-1 text-body-md text-(--color-text-primary) outline-none [field-sizing:content] placeholder:text-(--color-text-tertiary)"
        />
        <Button type="submit" size="icon-sm" aria-label="Send" disabled={busy || !text.trim()}>
          <ArrowUp className="size-4" aria-hidden />
        </Button>
      </form>
    </aside>
  );
}

const KIND: Record<StepChange["kind"], { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  added: { label: "New step", variant: "success" },
  changed: { label: "Changed", variant: "secondary" },
  moved: { label: "Moved", variant: "secondary" },
  removed: { label: "Removed", variant: "warning" },
};

function ProposalCard({ proposal: p, steps, busy, onApply, onDiscard, onUndo }: { proposal: Proposal; steps: Step[]; busy: boolean; onApply: (p: Proposal) => void; onDiscard: (p: Proposal) => void; onUndo: (p: Proposal) => void }) {
  if (p.status === "replaced") return <p className="text-body-sm text-(--color-text-tertiary)">Replaced by the changes below.</p>;
  const changes = stepChanges(p.before, p.after);
  const fits = same(p.before, steps);
  return (
    <div className="rounded-large border border-(--color-border-default)">
      <ul className="divide-y divide-(--color-border-default)">
        {changes.map((c) => (
          <li key={`${c.kind}-${c.name}`} className="space-y-2 px-3 py-3">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 text-body-md font-medium text-(--color-text-primary)">{c.title}</span>
              <Badge variant={KIND[c.kind].variant}>{KIND[c.kind].label}</Badge>
            </div>
            {c.fields.map((f) => (
              <Field key={f.label} field={f} before={p.before} after={p.after} />
            ))}
            {c.needs.length > 0 && <p className="text-body-sm text-(--color-warning-darkest)">You still need to fill in: {c.needs.join(", ")}.</p>}
            {c.sends && <p className="text-body-sm text-(--color-text-secondary)">Sends to {c.sends}. You&apos;ll approve this when you publish.</p>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t border-(--color-border-default) px-3 py-2.5">
        {p.status === "open" && fits && (
          <>
            <Button size="sm" disabled={busy} onClick={() => onApply(p)}>
              Apply
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => onDiscard(p)}>
              Discard
            </Button>
          </>
        )}
        {p.status === "open" && !fits && <p className="text-body-sm text-(--color-text-secondary)">The workflow has changed since. Ask again to get an up-to-date change.</p>}
        {p.status === "applied" && (
          <>
            <p className="flex-1 text-body-sm text-(--color-text-secondary)">Applied to your draft. Publish to make it live.</p>
            {same(p.after, steps) && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onUndo(p)}>
                <Undo2 className="size-4" aria-hidden />
                Undo
              </Button>
            )}
          </>
        )}
        {p.status === "discarded" && <p className="text-body-sm text-(--color-text-secondary)">Discarded. Nothing was changed.</p>}
        {p.status === "undone" && <p className="text-body-sm text-(--color-text-secondary)">Undone. The steps are back as they were.</p>}
      </div>
    </div>
  );
}

function Field({ field: f, before, after }: { field: FieldChange; before: Step[]; after: Step[] }) {
  const value = "max-h-48 overflow-y-auto whitespace-pre-line break-words";
  return (
    <dl className="text-body-sm">
      <dt className="text-(--color-text-tertiary)">{f.label}</dt>
      {f.from && (
        <dd className={`${value} text-(--color-text-tertiary) line-through`}>
          <span className="sr-only">Before: </span>
          {plainRefs(f.from, before)}
        </dd>
      )}
      <dd className={`${value} text-(--color-text-primary)`}>
        {f.from && <span className="sr-only">After: </span>}
        {f.to ? plainRefs(f.to, after) : "Nothing"}
      </dd>
    </dl>
  );
}

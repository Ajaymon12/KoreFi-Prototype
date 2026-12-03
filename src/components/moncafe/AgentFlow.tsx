"use client";
// Mon' Cafe's agents are real flows (lib/moncafe). /agent?id=… lands here for that account:
//  - a KoreFi agent with a flow template (chargebacks) → its flow, created published and on the first time;
//  - flow:<uuid> → any other flow (one made from a template);
//  - new-flow → pick a template, then open the new flow.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader } from "lucide-react";
import { PageHeader } from "@/components/shell/PageHeader";
import { mc } from "@/lib/moncafe/client";
import { TEMPLATES } from "@/lib/moncafe/pieces";
import { FlowBuilder } from "./builder/FlowBuilder";
import { PieceLogo } from "./builder/ui";
import { SetupNotice } from "./parts";

export const MONCAFE_SKILL_FLOWS = new Set(TEMPLATES.flatMap((t) => (t.skillId ? [t.skillId] : [])));

export function MonCafeAgent({ id }: { id: string }) {
  if (id === "new-flow") return <NewFlow />;
  if (id.startsWith("flow:")) return <FlowBuilder flowId={id.slice(5)} />;
  return <SkillFlow skill={id} />;
}

function SkillFlow({ skill }: { skill: string }) {
  const [flowId, setFlowId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    mc.agentFlow(skill)
      .then((f) => alive && setFlowId(f.id))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [skill]);
  if (error) return <SetupNotice className="m-6" error={error} />;
  if (!flowId)
    return (
      <div className="grid flex-1 place-items-center">
        <Loader className="size-6 animate-spin text-(--color-text-tertiary)" />
      </div>
    );
  return <FlowBuilder flowId={flowId} />;
}

function NewFlow() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = async (templateId: string) => {
    setBusy(templateId);
    try {
      const f = await mc.createFlow(templateId);
      router.replace(`/agent?id=flow:${f.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };
  return (
    <>
      <PageHeader title="New agent" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[880px] px-4 py-6 sm:px-6">
          <h2 className="text-subtitle-md font-medium text-(--color-text-primary)">Start from a template</h2>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">Each agent is a flow: a trigger, then steps that read Mon&apos; Cafe&apos;s reports, ask AI and message you on Telegram.</p>
          {error && <SetupNotice className="mt-4" error={error} />}
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {TEMPLATES.filter((t) => !t.skillId).map((t) => (
              <li key={t.id}>
                <button type="button" disabled={!!busy} onClick={() => create(t.id)} className="flex h-full w-full flex-col gap-3 rounded-large border border-(--color-border-default) p-4 text-left outline-none hover:border-[#6E41E2] hover:bg-[rgba(110,65,226,0.04)] focus-visible:outline-2 disabled:opacity-60">
                  <span className="flex gap-1.5">
                    {[...new Set(t.steps.map((s) => s.piece))].map((p) => (
                      <PieceLogo key={p} piece={p} size={28} />
                    ))}
                  </span>
                  <span className="text-body-md font-medium text-(--color-text-primary)">{busy === t.id ? "Creating…" : t.name}</span>
                  <span className="text-body-sm text-(--color-text-secondary)">{t.blurb}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

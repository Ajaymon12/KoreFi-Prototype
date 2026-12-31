"use client";
// Mon' Cafe's Agents list (Figma 715:2 "All" and 729:732 "Drafts"): the KoreFi character with one line on how
// many agents are running, search, then cards grouped by department. Drafts are dashed, and split into what
// the team started and what KoreFi has written for them. The other sample restaurants keep components/mvp3/AgentsPage.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader, Play, Plus, Search, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { asset } from "@/lib/asset";
import { FOLDERS } from "@/lib/mvp3/agents";
import { mc, useMe } from "@/lib/moncafe/client";
import { allows } from "@/lib/moncafe/people";
import { useAgents } from "@/components/mvp3/AgentsProvider";
import { useAccount } from "@/components/mvp3/AccountSwitcher";
import { CardMenu, useAgentCards, type Card } from "@/components/mvp3/AgentsPage";
import { focusRing } from "@/components/mvp3/styles";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { StartFromTemplate } from "./AgentFlow";
import { tabLook } from "./AgentHeader";

const isDraft = (c: Card) => c.kind === "draft";

const DEPARTMENTS = [
  { id: "operations", name: "Operations", note: "Chargebacks, labor and inventory across your outlets." },
  { id: "finance", name: "Finance", note: "Payouts, reconciliation and P&L." },
  { id: "growth", name: "Growth", note: "Menu prices and how you compare with nearby restaurants." },
] as const;

/** A customer's agents read only their delivery reports. */
const OWN_NOTES = { operations: "Unusual days at your stores.", finance: "What the delivery apps paid you.", growth: "What offers and ads cost you." };

const SKILLS = new Map(FOLDERS.flatMap((f) => f.skills.map((s) => [s.id, s] as const)));

/** The character in public/agents/small: the agent's own, its original's for a copy, else KoreFi. */
export const artFor = (skillId: string) => (SKILLS.has(skillId) ? skillId : "korefi");
export const artOf = (c: Card) => artFor(c.from ?? c.id);

/** When it runs: the flow's own schedule, else the catalog's, worded the same way. */
function scheduleOf(c: Card) {
  if (c.meta.startsWith("Telegram · ")) return c.meta.slice("Telegram · ".length);
  const cadence = SKILLS.get(c.id)?.cadence;
  return cadence ? cadence.replace(/^Report every/, "Every").replace("1st at", "the 1st,") : c.meta;
}

/** A team draft made in the builder says how many steps it has and what they do, as a sentence. */
function blurbOf(c: Card) {
  const m = c.id.startsWith("flow:") && c.blurb.match(/^(\d+) steps · (.*)$/);
  return m ? `${m[1]} steps: ${m[2].split(" → ").map((s) => s.charAt(0).toLowerCase() + s.slice(1)).join(", ")}.` : c.blurb;
}

/** A character with a prop. The art spills a little past its square: to the left, or below for KoreFi. */
export function Art({ name, size }: { name: string; size: number }) {
  const korefi = name === "korefi";
  return (
    <span aria-hidden className="relative shrink-0" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" src={asset(`/agents/small/${name}.svg`)} className="absolute top-0 max-w-none" style={{ height: size * (korefi ? 1.056 : 1), left: korefi ? 0 : -size * 0.048 }} />
    </span>
  );
}

export const surface = "border border-[#e6e1dc] bg-linear-to-b from-white from-15% to-[#fdfcfb] to-85% shadow-[0_5px_18px_rgb(74_52_42/0.05),inset_-4px_-6px_22px_rgb(143_128_117/0.06)] dark:border-(--color-border-default) dark:from-(--color-background-secondary) dark:to-(--color-background-secondary)";
const secondary = "inline-flex items-center gap-1.5 rounded-medium border border-(--color-border-default) bg-linear-to-b from-white to-[#f8f4f1] text-body-md text-(--color-text-primary) shadow-[0_2px_6px_rgb(74_52_42/0.06),inset_0_-2px_5px_rgb(168_154_144/0.16)] hover:border-(--color-border-darker) disabled:opacity-60 dark:from-(--color-background-secondary) dark:to-(--color-background-secondary)";

function AgentCard({ c, canEdit }: { c: Card; canEdit: boolean }) {
  const router = useRouter();
  const { getWorkflow, runAgent, duplicateAgent } = useAgents();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = isDraft(c);
  // Cards with a real flow have no mock workflow behind them.
  const flowCard = c.id.startsWith("flow:") || c.meta.startsWith("Telegram · ");
  const w = flowCard ? null : getWorkflow(c.id);
  const href = `/agent?id=${c.id}`;
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  // A KoreFi agent nobody has opened yet gets its flow first.
  const flowId = async () => (c.id.startsWith("flow:") ? c.id.slice(5) : (await mc.agentFlow(c.id)).id);

  const run = async () => {
    if (w) {
      runAgent(w);
      return router.push("/");
    }
    setBusy(true);
    setError(null);
    try {
      await mc.runFlow(await flowId());
      router.push(href);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  const duplicate = async () => {
    if (w) return router.push(`/agent?id=${duplicateAgent(w)}`);
    setError(null);
    try {
      router.push(`/agent?id=flow:${(await mc.duplicateFlow(await flowId())).id}&tab=workflow`);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <li
      className={cn(
        "group relative flex min-w-0 flex-col gap-3 rounded-large px-5 pt-5 pb-4 transition-[border-color,box-shadow,translate]",
        draft
          ? "border border-dashed border-(--color-border-darker) bg-linear-to-b from-white/70 from-15% to-[#fbf9f7]/70 to-85% dark:from-transparent dark:to-transparent"
          : cn(surface, "hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgb(74_52_42/0.1)] active:translate-y-0 active:shadow-none"),
        "hover:border-(--color-border-darker)",
      )}
    >
      <div className="flex items-center gap-3">
        <Art name={artOf(c)} size={40} />
        {/* The whole card opens the agent; Run and the menu sit above the link. */}
        <Link href={href} transitionTypes={["on"]} className="min-w-0 flex-1 truncate text-body-lg font-medium text-(--color-text-primary) outline-none after:absolute after:inset-0 after:rounded-large focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus-primary)">
          {c.title}
        </Link>
        <CardMenu c={c} onDuplicate={canEdit ? () => void duplicate() : undefined} />
      </div>
      <p className="line-clamp-2 h-[42px] text-body-md text-(--color-text-secondary)">{blurbOf(c)}</p>
      {error && (
        <p role="alert" className="text-body-sm text-(--color-text-danger)">
          {error}
        </p>
      )}
      <div className="flex min-h-[43px] items-center justify-between gap-3 border-t border-(--color-border-default) pt-3">
        <span className="flex min-w-0 items-center gap-1.5 text-body-sm text-(--color-text-secondary)">
          <Send className="size-[13px] shrink-0" aria-hidden />
          <span className="truncate">{c.kind === "idle" && flowCard ? `Paused · ${scheduleOf(c)}` : scheduleOf(c)}</span>
        </span>
        {draft ? (
          <span className="shrink-0 rounded-circle bg-black/7 px-2.5 py-1 text-body-sm text-(--color-text-secondary) dark:bg-white/10">Draft</span>
        ) : (
          canEdit && (
            <button type="button" disabled={busy} onClick={() => void run()} aria-label={`Run ${c.title} now`} className={cn(secondary, focusRing, "relative z-10 shrink-0 px-3 py-1.5")}>
              {busy ? <Loader className="size-3.5 animate-spin" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
              {busy ? "Running…" : "Run"}
            </button>
          )
        )}
      </div>
    </li>
  );
}

function Group({ id, art, name, note, count, cards, canEdit }: { id: string; art: string; name: string; note: string; count: number; cards: Card[]; canEdit: boolean }) {
  return (
    <section aria-labelledby={`group-${id}`} className="space-y-4">
      <div className="flex items-center gap-3 border-b border-(--color-border-default) pb-3">
        <Art name={art} size={40} />
        <div className="min-w-0">
          <h2 id={`group-${id}`} className="flex items-center gap-2 text-[18px] leading-[1.2] tracking-[-0.01em] text-(--color-text-primary)">
            {name}
            <span className="text-body-md tracking-normal text-(--color-text-secondary)">{count}</span>
          </h2>
          <p className="mt-0.5 text-body-sm text-(--color-text-secondary)">{note}</p>
        </div>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <AgentCard key={c.id} c={c} canEdit={canEdit} />
        ))}
      </ul>
    </section>
  );
}

export function MonCafeAgents() {
  const router = useRouter();
  const { account } = useAccount();
  const me = useMe();
  const canEdit = !!me && allows(me, "editor");
  const cards = useAgentCards();
  const [tab, setTab] = useState<"all" | "drafts">("all");
  const [q, setQ] = useState("");

  const needle = q.trim().toLowerCase();
  const found = (c: Card) => !needle || `${c.title} ${blurbOf(c)} ${c.team ?? ""}`.toLowerCase().includes(needle);
  const drafts = cards.filter(isDraft);
  const published = cards.filter((c) => !isDraft(c));
  const running = published.filter((c) => !(c.kind === "idle" && c.meta.startsWith("Telegram · "))).length;
  const shownDrafts = drafts.filter(found);
  // Catalog agents are KoreFi's; anything else (a copy, or one written in the builder) is the team's.
  const team = shownDrafts.filter((c) => !SKILLS.has(c.id));
  const ready = shownDrafts.filter((c) => SKILLS.has(c.id));
  const departments = DEPARTMENTS.map((d) => ({ ...d, note: account.own ? OWN_NOTES[d.id] : d.note, cards: published.filter((c) => (c.agent ?? "operations") === d.id && found(c)) })).filter((d) => d.cards.length);
  // The All tab previews three drafts, KoreFi's first; a search shows every match.
  const preview = needle ? shownDrafts : [...ready, ...team].slice(0, 3);
  const empty = tab === "all" ? !departments.length && !shownDrafts.length : !shownDrafts.length;

  const headline =
    tab === "drafts"
      ? drafts.length === 1
        ? "1 draft is waiting to be published. Publish it to start it."
        : `${drafts.length} drafts are waiting to be published. Publish one to start it.`
      : account.own && !cards.length
        ? "You don’t have any agents yet."
      : running === 1
        ? "1 agent is running for you."
        : `${running} agents are running for you.`;
  const searchLabel = tab === "drafts" ? "Search drafts" : "Search agents";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white dark:bg-(--color-background-primary)">
      <header className="shrink-0 border-b border-(--color-border-default)">
        <div className="flex min-h-[57px] flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <h1 className="text-body-md font-medium text-(--color-text-primary)">Agents</h1>
          {canEdit && (
            <button type="button" onClick={() => router.push("/agent?id=new-flow")} className={cn("inline-flex h-[41px] items-center gap-2 rounded-medium bg-linear-to-b from-[#4a433e] via-[#2a2522] to-[#1b1816] pr-5 pl-4 text-body-md text-white shadow-[0_3px_9px_rgb(31_28_26/0.2),inset_0_-3px_6px_rgb(255_157_92/0.16),inset_0_1.2px_0.8px_rgb(255_255_255/0.34)] hover:brightness-125", focusRing)}>
              <Plus className="size-4" aria-hidden />
              New agent
            </button>
          )}
        </div>
        <div className="mt-4 px-4 sm:px-6">
          <Tabs value={tab} onValueChange={(v) => setTab(v as "all" | "drafts")}>
            <TabsList variant="line" className="gap-7 group-data-[orientation=horizontal]/tabs:h-[39px]">
              {(["all", "drafts"] as const).map((t) => (
                <TabsTrigger key={t} value={t} aria-controls="agents-panel" className={tabLook}>
                  {t === "all" ? "All" : "Drafts"}
                  <span className="text-body-md font-normal tabular-nums text-(--color-text-secondary)">{t === "all" ? cards.length : drafts.length}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </header>

      <div id="agents-panel" role="tabpanel" className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-10 px-4 py-6 sm:px-8 lg:gap-[52px] lg:py-[52px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex min-w-0 items-center gap-6">
              <Art name="korefi" size={68} />
              <div className="min-w-0 max-w-[560px]">
                <p className="text-body-md font-medium text-(--color-text-secondary)">{account.name}</p>
                <p className="mt-2 text-[22px] leading-[1.2] tracking-[-0.02em] text-(--color-text-primary) sm:text-[26px]">{headline}</p>
              </div>
            </div>
            <label className={cn(surface, "relative flex h-[47px] w-full items-center gap-2 rounded-large px-4 focus-within:border-(--color-focus-primary) sm:w-80")}>
              <span className="sr-only">{searchLabel}</span>
              <Search className="size-4 shrink-0 text-(--color-text-secondary)" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchLabel} className="min-w-0 flex-1 bg-transparent text-body-md text-(--color-text-primary) outline-none placeholder:text-(--color-text-secondary)" />
            </label>
          </div>

          {account.own && canEdit && !cards.length && <StartFromTemplate />}
          {empty && !(account.own && canEdit && !cards.length) && <p className="py-10 text-center text-body-md text-(--color-text-secondary)">{needle ? `No ${tab === "drafts" ? "drafts" : "agents"} match “${q.trim()}”` : "Nothing here yet."}</p>}

          {tab === "all" ? (
            <>
              {departments.map((d) => (
                <Group key={d.id} id={d.id} art={d.id} name={d.name} note={d.note} count={d.cards.length} cards={d.cards} canEdit={canEdit} />
              ))}
              {preview.length > 0 && (
                <div className="space-y-4">
                  <Group id="drafts" art="korefi" name="Drafts" note="Agents being written. Publish one to start it." count={shownDrafts.length} cards={preview} canEdit={canEdit} />
                  {shownDrafts.length > preview.length && (
                    <div className="flex justify-center">
                      <button type="button" onClick={() => setTab("drafts")} className={cn(secondary, focusRing, "h-[43px] px-5")}>
                        See all {shownDrafts.length} drafts
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {team.length > 0 && <Group id="team" art="korefi" name="Started by your team" note="Copies and agents your team began. Finish the steps, then publish." count={team.length} cards={team} canEdit={canEdit} />}
              {ready.length > 0 && <Group id="ready" art="korefi" name="Ready-made by KoreFi" note="Agents KoreFi has written for you. Check them, then publish to start one." count={ready.length} cards={ready} canEdit={canEdit} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

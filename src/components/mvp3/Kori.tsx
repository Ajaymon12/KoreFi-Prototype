"use client";
// Kori: one chat for every page (Figma "Korefi – Agents" › Ask Kori). The top bar's button opens it on the right of the
// page being looked at; the full-page chat (/) is the same conversation with the whole width. Only one side panel shows
// at a time: opening Kori covers the page's detail panel (it waits behind, "Back to …"), opening a detail closes Kori.
import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, History, Maximize2, Sparkles, SquarePen, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { mc } from "@/lib/moncafe/client";
import { useDock } from "@/components/ui/Dock";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { useAccount } from "./AccountSwitcher";
import { isReal } from "@/lib/mvp3/accounts";
import { useAgents, type CanvasId, type KoriPage } from "./AgentsProvider";
import { ChatMessages, Composer, ComposerNote } from "./AgentChat";
import { KoriMark } from "./KoriMark";
import { focusRing, iconButton, pill } from "./styles";

const PAGES: Record<string, string> = {
  "/home": "Home",
  "/agents": "Agents",
  "/dashboards": "Dashboards",
  "/pnl": "P&L",
  "/restaurant": "My restaurant",
  "/integrations": "Integrations",
  "/settings": "Settings",
  "/drafts": "Drafts",
  "/automations": "Automations",
};

/** The page Kori would open beside, or null where there's a chat already (the full-page chat, the sample agent editor). */
function useKoriPage(): (KoriPage & { canvas?: CanvasId }) | null {
  const path = usePathname().replace(/(.)\/$/, "$1");
  const params = useSearchParams();
  const { account } = useAccount();
  const { dashboards, getWorkflow } = useAgents();
  const id = params.get("id") ?? "";
  if (path === "/") return null;
  if (path === "/dashboard") {
    const d = dashboards.find((x) => x.id === id);
    return { key: `dashboard:${id}`, label: d?.title ?? "This dashboard", canvas: d?.report ?? `dash:${id}` };
  }
  if (path === "/agent") {
    if (!isReal(account) && params.get("edit")) return null;
    return { key: `agent:${id}`, label: getWorkflow(id)?.title ?? "This agent" };
  }
  return { key: path, label: PAGES[path] ?? "This page" };
}

export function KoriButton() {
  return (
    <Suspense>
      <Trigger />
    </Suspense>
  );
}

function Trigger() {
  const page = useKoriPage();
  const { kori, openKori, closeKori } = useAgents();
  if (!page) return null;
  return (
    <>
      <button
        type="button"
        id="kori-button"
        aria-expanded={kori}
        aria-controls="kori-panel"
        title="Ask Kori, your AI assistant"
        onClick={() => (kori ? closeKori() : openKori(page.key))}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-circle border pr-3 pl-1 text-body-md font-medium transition-colors",
          kori ? "border-(--color-primary) bg-(--brand-300) text-(--color-text-clickable)" : "border-transparent bg-(--brand-300) text-(--color-text-primary) hover:bg-(--brand-500)",
          focusRing,
        )}
      >
        <KoriMark size={24} className="bg-white" />
        Kori
      </button>
      <span aria-hidden className="h-5 w-px shrink-0 bg-(--color-border-default)" />
    </>
  );
}

export function KoriPanel() {
  return (
    <Suspense>
      <Panel />
    </Suspense>
  );
}

const iconBtn = cn(iconButton, "size-8 [&_svg]:size-4");
const IDEAS = ["How did we do last week?", "What needs my attention?"];

function Panel() {
  const page = useKoriPage();
  const dock = useDock();
  const router = useRouter();
  const { account } = useAccount();
  const { kori, closeKori, about, setAbout, active, threads, open, newChat, canvas, send, busy } = useAgents();
  const on = kori && !!page;

  // Mon' Cafe's agents are named by their real flow, which the page's address doesn't carry.
  const [names, setNames] = useState<Record<string, string>>({});
  const agentId = page?.key.startsWith("agent:") ? page.key.slice(6) : null;
  useEffect(() => {
    if (!on || !agentId || !isReal(account)) return;
    let alive = true;
    mc.flows()
      .then((fs) => {
        const f = fs.find((x) => `flow:${x.id}` === agentId || x.state?.skillId === agentId);
        if (alive && f) setNames((n) => ({ ...n, [agentId]: f.name }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [on, agentId, account]);

  // The tag follows the page; the owner can take it off for this page.
  const key = page?.key;
  const label = (agentId && names[agentId]) || page?.label;
  useEffect(() => {
    setAbout(on && key && label ? { key, label } : null);
  }, [on, key, label, setAbout]);
  // The full-page chat takes over from the panel.
  useEffect(() => {
    if (!page && kori) closeKori();
  }, [page, kori, closeKori]);

  // One side panel at a time. Kori covers an open detail; opening a detail (or another row) puts it back on top.
  const setCovered = dock?.setCovered;
  const showing = dock?.owner ? `${dock.owner}|${dock.label ?? ""}` : null;
  const was = useRef(showing);
  useEffect(() => {
    setCovered?.(on);
  }, [on, setCovered]);
  useEffect(() => {
    if (on && showing && showing !== was.current) closeKori();
    was.current = showing;
  }, [on, showing, closeKori]);

  // A dashboard or report opened from the chat: the full-page chat shows it, with the conversation still beside it.
  const lastCanvas = useRef(canvas);
  useEffect(() => {
    if (on && canvas && canvas !== lastCanvas.current && canvas !== page?.canvas) router.push("/");
    lastCanvas.current = canvas;
  }, [on, canvas, page?.canvas, router]);

  // Kept mounted while it slides out.
  const [leaving, setLeaving] = useState(false);
  const [wasOn, setWasOn] = useState(on);
  if (wasOn !== on) {
    setWasOn(on);
    setLeaving(!on);
  }
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(false), 260);
    return () => window.clearTimeout(t);
  }, [leaving]);

  const close = () => {
    closeKori();
    document.getElementById("kori-button")?.focus();
  };
  const recent = threads.filter((t) => !t.hidden && t.messages.length).slice(0, 8);

  return (
    <div
      id="kori-panel"
      inert={!on}
      className={cn(
        "shrink-0 overflow-hidden bg-(--color-background-primary) motion-safe:transition-[width] max-lg:fixed max-lg:inset-x-2 max-lg:top-[54px] max-lg:bottom-2 max-lg:z-40 max-lg:rounded-large max-lg:shadow-[0_8px_32px_rgb(0_0_0/0.12)]",
        on ? "ease-out lg:w-[380px] lg:duration-350" : "ease-in max-lg:hidden lg:w-0 lg:duration-250",
      )}
    >
      {(on || leaving) && (
        <div className="h-full lg:w-[380px] lg:p-3">
          <aside
            aria-label="Kori, AI assistant"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) close(); // not from a menu, which closes itself
            }}
            className="@container/chat flex h-full min-w-0 flex-col overflow-hidden rounded-large border border-(--color-border-default) bg-(--color-background-secondary) shadow-[0_1px_2px_rgb(0_0_0/0.04),0_4px_16px_rgb(0_0_0/0.05)]"
          >
            {dock?.owner && (
              <button type="button" onClick={close} className={cn("flex shrink-0 items-center gap-1 border-b border-(--color-border-default) px-3 py-2 text-left text-body-sm text-(--color-text-secondary) hover:text-(--color-text-primary)", focusRing)}>
                <ChevronLeft className="size-4 shrink-0" aria-hidden />
                <span className="truncate">Back to {dock.label ?? "details"}</span>
              </button>
            )}
            <header className="flex shrink-0 items-center gap-2 border-b border-(--color-border-default) py-2.5 pr-2 pl-3">
              <KoriMark size={28} />
              <div className="min-w-0 flex-1">
                <h2 className="text-body-md leading-tight font-medium text-(--color-text-primary)">Kori</h2>
                <p className="flex items-center gap-1 text-body-sm leading-tight text-(--color-text-secondary)">
                  <Sparkles className="size-3 text-(--color-primary)" aria-hidden />
                  AI assistant
                </p>
              </div>
              <button type="button" aria-label="New chat" title="New chat" onClick={newChat} className={iconBtn}>
                <SquarePen aria-hidden />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger aria-label="Past chats" title="Past chats" className={iconBtn}>
                  <History aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72">
                  {recent.length ? (
                    recent.map((t) => (
                      <DropdownMenuItem key={t.id} onSelect={() => open(t.id)}>
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        <span className="shrink-0 text-body-sm text-(--color-text-tertiary)">{t.at}</span>
                      </DropdownMenuItem>
                    ))
                  ) : (
                    <p className="px-2 py-1.5 text-body-md text-(--color-text-secondary)">No past chats yet.</p>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <button type="button" aria-label="Open full page" title="Open full page" onClick={() => router.push("/")} className={cn(iconBtn, "max-lg:hidden")}>
                <Maximize2 aria-hidden />
              </button>
              <button type="button" aria-label="Close Kori" title="Close  Esc" onClick={close} className={iconBtn}>
                <X aria-hidden />
              </button>
            </header>

            {about && (
              <div className="flex shrink-0 px-3 pt-3">
                <span className="inline-flex max-w-full items-center gap-1 rounded-medium border border-(--color-border-default) bg-(--color-neutral-lightest) py-0.5 pr-0.5 pl-2 text-body-sm text-(--color-text-secondary)">
                  About: <span className="truncate text-(--color-text-primary)">{about.label}</span>
                  <button type="button" aria-label={`Stop asking about ${about.label}`} onClick={() => setAbout(null)} className={cn(iconButton, "size-5 shrink-0")}>
                    <X className="size-3" aria-hidden />
                  </button>
                </span>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
              {active ? (
                <ChatMessages thread={active} />
              ) : (
                <div className="space-y-3">
                  <p className="text-body-md text-(--color-text-primary)">What would you like to know?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {IDEAS.map((q) => (
                      <button key={q} type="button" disabled={busy} onClick={() => send(q)} className={cn(pill, "px-3 py-1.5 text-left")}>
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="shrink-0 px-3 pb-3">
              <Composer />
              <ComposerNote />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

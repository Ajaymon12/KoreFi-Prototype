"use client";
// Before and after the stock-count call: allowing the microphone, sharing the count, a call that ended early or dropped,
// and a blocked microphone. Design: Figma "Stock count call, full flow (light)" 1195:68848, rows 1, 5 and 6.

import { useSyncExternalStore } from "react";
import { Check, Clock, MicOff, Phone, WifiOff } from "lucide-react";
import { callWords } from "@/lib/moncafe/callWords";
import { settled, type CountCallItem, type CountCallReply } from "@/lib/moncafe/countCall";
import { itemName, type Lang } from "@/lib/moncafe/languages";
import type { CountCard } from "@/lib/moncafe/staffPractice";
import { amountOf, Backdrop, Badged, CallHeader, ItemRow, ItemsCard, look, numberOf, oneOf, TwoButtons, Words } from "./callParts";
import { Button, Notice } from "./phoneParts";
import { clock, Picture } from "./staffParts";
import { ZonesCard } from "./StockCall";
import { Ring } from "./Summary";

const Page = ({ lang, seconds, onBack, children }: { lang: Lang; seconds: number; onBack: () => void; children: React.ReactNode }) => (
  <Backdrop lang={lang}>
    <CallHeader seconds={seconds} back="Back" onBack={onBack} />
    <div className={look.middle} style={{ paddingBottom: "max(env(safe-area-inset-bottom), 24px)" }}><div className={`${look.centre} ${look.swap}`}>{children}</div></div>
  </Backdrop>
);

const ASKED = "kf-mic-asked";
/** The browser is about to ask for the microphone, and they haven't been told on this phone. */
export async function micIsNew(): Promise<boolean> {
  try {
    if (localStorage.getItem(ASKED)) return false;
    return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "prompt";
  } catch {
    return false;
  }
}
export function AllowMic({ lang, onGo, onType, onBack }: { lang: Lang; onGo: () => void; onType: () => void; onBack: () => void }) {
  const w = callWords(lang);
  const go = () => {
    try {
      localStorage.setItem(ASKED, "1");
    } catch {}
    onGo();
  };
  return (
    <Page lang={lang} seconds={0} onBack={onBack}>
      <div className="mx-auto"><Badged /></div>
      <Words title={w.allow} detail={w.allowWhy} />
      <div className="mt-2 flex flex-col gap-2"><Button kind="dark" onClick={go}>{w.go}</Button><Button kind="glass" onClick={onType}>{w.type}</Button></div>
    </Page>
  );
}

/** How to turn the microphone on, for the phone they have. Not checked on every phone. */
function steps(ua: string): [string, string[]] {
  if (/iPhone|iPad/.test(ua)) return ["iPhone", ["Open Settings on your iPhone", `Tap Apps, then ${/CriOS/.test(ua) ? "Chrome" : "Safari"}`, "Turn on Microphone"]];
  if (/Android/.test(ua)) return ["Android", ["Open Settings on your phone", "Tap Apps, Chrome, then Permissions", "Allow Microphone"]];
  return ["This browser", ["Click the icon beside the web address", "Find Microphone", "Choose Allow"]];
}
export function NoMic({ onRetry, onType }: { onRetry: () => void; onType: () => void }) {
  const ua = useSyncExternalStore(() => () => {}, () => navigator.userAgent, () => "");
  const [phone, how] = steps(ua);
  return (
    <Page lang="en" seconds={0} onBack={onType}>
      <div className="mx-auto"><Badged><MicOff size={20} strokeWidth={1.75} /></Badged></div>
      <Words title="KoreFi can’t hear you" detail="Your phone is blocking the microphone." />
      <ItemsCard title="How to turn it on" aside={phone}>
        {how.map((t, i) => <div key={t} className={look.row}><span className={look.step}>{i + 1}</span><span className="text-[17px] leading-6 font-medium">{t}</span></div>)}
      </ItemsCard>
      <TwoButtons left={{ label: "Type instead", onClick: onType }} right={{ label: "Try again", onClick: onRetry }} />
    </Page>
  );
}

/** `card`: the count waiting to be shared, or already shared. `before`: the one their manager has. */
export function AfterCall({ why, seconds, reply, card, before, to, busy, problem, name, onShare, onList, onResume, onDone }: { why: "ended" | "lost"; seconds: number; reply: CountCallReply; card?: CountCard; before?: CountCard; to: string; busy: boolean; problem: string; name: string; onShare: () => void; onList: () => void; onResume: () => void; onDone: () => void }) {
  const { lang } = reply;
  const w = callWords(lang);
  const n = reply.items.filter(settled).length;
  const page = { lang, seconds, onBack: onDone };
  const wrong = problem && <Notice title={problem} />;

  if (card?.shared)
    return (
      <Page {...page}>
        <div className="mx-auto"><Badged size={104} orange><Check size={22} strokeWidth={2.5} /></Badged></div>
        <Words title={w.shared(to || w.manager)} detail={w.nice(name)} />
        <ItemsCard title={card.outlet} aside={w.sent(clock(card.shared))}>
          <ItemRow picture={<Picture name={card.items[0].name} />} title={w.countedWord} value={w.items(card.items.filter(settled).length)} />
          <ItemRow picture={<Clock size={26} strokeWidth={1.5} className="mx-[3px] shrink-0" aria-hidden />} title={w.took} value={w.minutes(Math.max(1, Math.round(seconds / 60)))} />
        </ItemsCard>
        {wrong}
        <TwoButtons left={{ label: w.see, onClick: onList }} right={{ label: w.doneButton, onClick: onDone }} />
      </Page>
    );

  if (card) {
    const was = (i: CountCallItem) => before?.items.find((b) => b.key === i.key);
    const changed = before?.shared ? card.items.filter((i) => { const b = was(i); return !!b && (b.count !== i.count || b.na !== i.na); }) : [];
    // A few numbers put right. More than that is a new count.
    if (before?.shared && changed.length && changed.length <= 3)
      return (
        <Page {...page}>
          <div className="mx-auto"><Badged orange>{changed.length}</Badged></div>
          <Words title={w.changed(changed.length)} detail={w.still(clock(before.shared))} />
          <ItemsCard title={w.what} aside={w.items(changed.length)}>
            {changed.map((i) => { const b = was(i)!; return <ItemRow key={i.key} picture={<Picture name={i.name} />} title={itemName(i.name, lang)} detail={oneOf(i, lang)} was={b.count == null ? undefined : numberOf(b, b.count, lang)[0]} value={i.count == null ? "–" : amountOf(i, i.count, lang)} />; })}
          </ItemsCard>
          {wrong}
          <TwoButtons left={{ label: w.notYet, onClick: onList, disabled: busy }} right={{ label: busy ? w.sharing : w.shareNew, onClick: onShare, disabled: busy }} />
        </Page>
      );
    return (
      <Page {...page}>
        <div className="mx-auto"><Ring done={n} total={reply.items.length} word={w.done} of={w.of} /></div>
        <Words title={w.ready} />
        <ZonesCard items={reply.items} lang={lang} title={w.today} aside={w.items(reply.items.length)} />
        {wrong}
        <TwoButtons left={{ label: w.check, onClick: onList, disabled: busy }} right={{ label: busy ? w.sharing : w.share, onClick: onShare, disabled: busy }} />
        {n < reply.items.length && <Button kind="glass" disabled={busy} onClick={onResume}>{w.resume}</Button>}
      </Page>
    );
  }

  return (
    <Page {...page}>
      <div className="mx-auto"><Badged>{why === "lost" ? <WifiOff size={20} strokeWidth={1.75} /> : <Phone size={20} strokeWidth={1.75} />}</Badged></div>
      <Words title={why === "lost" ? w.lost : w.ended} detail={w.saved} />
      <ZonesCard items={reply.items} lang={lang} title={w.soFar} aside={w.of(n, reply.items.length)} />
      {why !== "lost" && wrong}
      <TwoButtons left={why === "lost" ? { label: w.type, onClick: onList } : { label: w.later, onClick: onDone }} right={{ label: w.resume, onClick: onResume }} />
    </Page>
  );
}

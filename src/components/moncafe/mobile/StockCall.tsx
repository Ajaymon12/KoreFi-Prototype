"use client";
// The stock-count call: the whole list first, then only what was just said, large, with the list folded away. The voice
// can say everything; the screen shows one short line. Design: Figma "Stock count call, full flow (light)" 1195:68848.

import { Fragment, useEffect, useRef, useState, type RefObject } from "react";
import { ArrowUp, AudioLines, Check, ChevronDown, ChevronUp, Keyboard, Languages, Mic, MicOff, Plus, Sparkles, X } from "lucide-react";
import { callWords, shortHeard, shortLine } from "@/lib/moncafe/callWords";
import { countText, settled, zonesOf, type CountCallItem, type CountCallReply } from "@/lib/moncafe/countCall";
import { inLanguage, itemName, screenWord, zoneName, type Lang } from "@/lib/moncafe/languages";
import { countsIn } from "@/lib/moncafe/spoken";
import { COUNT_ITEMS, STOCK_NAMES } from "@/lib/moncafe/stockList";
import { amountOf, Backdrop, Badged, CallHeader, FlowWave, ItemRow, ItemsCard, look, numberOf, oneOf, TwoButtons, Words } from "./callParts";
import { LanguagePicker, langName, ModelPicker, modelName, type ModelKind } from "./countSheets";
import { Button, css, RoundButton, Row, Sheet } from "./phoneParts";
import type { useCall } from "./StaffCall";
import { Art, clock, Picture, staff } from "./staffParts";
import { Ring } from "./Summary";

export type Choice = { label: string; say: string };
/** What was said on this call. */
export type Turn = { you: boolean; text: string; at: number };
type Live = ReturnType<typeof useCall>;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `items` with the numbers they're saying right now, before the server has them. `soon`: which those are. */
function hearNow(reply: CountCallReply, hearing: string) {
  // A second number for something counted may be more of it, so that one waits for the server.
  // The server's number takes over once it has these words.
  const soon = hearing && hearing.trim() !== reply.heard ? countsIn(hearing, COUNT_ITEMS, reply.whichSize == null ? reply.asking : "", reply.lang) : {};
  // What they're saying is which pack size: the server puts the two together.
  if (reply.whichSize != null) delete soon[reply.asking];
  const fresh = reply.items.filter((i) => i.key in soon && i.count == null).map((i) => i.key);
  return { fresh, items: reply.items.map((i) => (fresh.includes(i.key) ? { ...i, count: soon[i.key], odd: null, na: false } : i)) };
}

export function StockCall({ call, reply, choices, log, lang, onFix, onReport }: { call: Live; reply: CountCallReply | null; choices: Choice[]; log: Turn[]; lang: Lang; onFix: (key: string) => void; onReport: (what: string) => void }) {
  const w = callWords(lang);
  const root = useRef<HTMLDivElement>(null);
  /** Where each picture was while connecting, so it can drop into its place in the list. */
  const from = useRef(new Map<string, DOMRect>());
  const [ready, setReady] = useState(false);
  /** null: it opens and folds by itself. Once they choose, it stays that way. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [typing, setTyping] = useState(false);
  const [report, setReport] = useState<"" | "ask" | "done">("");
  const [mounted] = useState(() => Date.now());

  const started = !!reply && call.phase !== "thinking";
  useEffect(() => {
    if (ready || !started) return;
    // A fast connection still shows the picking up, instead of a flash.
    const t = setTimeout(() => {
      root.current?.querySelectorAll<HTMLElement>("[data-ring]").forEach((e) => from.current.set(e.dataset.ring!, e.getBoundingClientRect()));
      setReady(true);
    }, Math.max(0, 1_600 - (Date.now() - mounted)));
    return () => clearTimeout(t);
  }, [ready, started, mounted]);
  useEffect(() => {
    if (ready && root.current) return land(root.current, from.current);
  }, [ready]);

  const phase = !ready ? "off" : call.muted ? "off" : call.phase;
  const word = !ready ? w.connecting : call.muted ? w.muted : !call.signal ? w.noSignal : { listening: w.listening, speaking: w.speaking, thinking: w.thinking }[call.phase];
  const ask = () => (call.hold(true), setReport("ask"));
  const carryOn = () => (call.hold(false), setReport(""));

  let body;
  if (!ready || !reply) body = <Connecting n={reply?.items.length ?? STOCK_NAMES.length} lang={lang} />;
  else if (typing) body = <Typing log={log} lang={lang} onSend={(t) => call.say(t)} onHold={call.hold} onBack={() => setTyping(false)} />;
  else if (report)
    body = (
      <div className={`${look.middle} ${look.swap}`} key="report">
        <div className={look.centre}>
          {report === "ask" ? (
            <>
              <Words title={w.wrong} detail={w.paused} />
              <div className="flex flex-col gap-2">{w.wrongs.map((x, i) => <Button key={x} kind="glass" onClick={() => (onReport(callWords("en").wrongs[i]), setReport("done"))}>{x}</Button>)}</div>
            </>
          ) : <Words title={w.noted} detail={w.notedWhy} />}
          <Button kind="dark" onClick={carryOn}>{w.backCount}</Button>
        </div>
        <div className={look.room} />
      </div>
    );
  else body = <Counting call={call} reply={reply} choices={choices} lang={lang} chosen={chosen} setChosen={setChosen} onFix={onFix} />;

  return (
    <Backdrop lang={lang}>
      <div ref={root} className="relative flex min-h-0 flex-1 flex-col">
        <div className={look.light} data-on={(phase === "listening" && call.signal && !typing) || undefined} aria-hidden />
        <CallHeader seconds={call.seconds} back="End the call and go to the chat" onBack={call.hangUp} onFlag={ready && !report ? ask : undefined} />
        {body}
        {!typing && (
          <div className={look.bar}>
            <RoundButton aria-label="Type instead. The call stays on" className={css.big} disabled={!ready} onClick={() => (report && carryOn(), setTyping(true))}><Keyboard size={24} strokeWidth={1.75} /></RoundButton>
            <RoundButton aria-label={call.muted ? "Turn the microphone on" : "Turn the microphone off"} aria-pressed={call.muted} className={`${css.big} ${call.muted ? css.off : ""}`} onClick={call.mute}>
              {call.muted ? <MicOff size={24} strokeWidth={1.75} /> : <Mic size={24} strokeWidth={1.75} />}
            </RoundButton>
            <FlowWave phase={phase} word={word} />
            <RoundButton aria-label="End the call" className={`${css.big} ${css.end}`} onClick={call.hangUp}><X size={24} /></RoundButton>
          </div>
        )}
      </div>
    </Backdrop>
  );
}

// ───────── Picking up ─────────

const INNER = ["Tofu", "Cilantro", "Bell pepper", "Fried garlic"];
function Connecting({ n, lang }: { n: number; lang: Lang }) {
  const w = callWords(lang);
  const ring = (names: string[], r: number, first: number) =>
    names.map((name, i) => {
      const a = (i / names.length) * 2 * Math.PI + (r > 100 ? 0 : Math.PI / 4);
      return <span key={name} style={{ transform: `translate(${Math.round(Math.cos(a) * r)}px, ${Math.round(Math.sin(a) * r)}px)`, animationDelay: `${(first + i) * 70}ms` }}><span data-ring={name}><Picture name={name} size={36} /></span></span>;
    });
  return (
    <div className={look.middle}>
      <div className={look.centre}>
        <div className={look.orbit} aria-hidden>
          <i /><i />
          <div className={look.ring} data-out>{ring(STOCK_NAMES.filter((x) => !INNER.includes(x)), 128, 4)}</div>
          <div className={look.ring}>{ring(INNER, 82, 0)}</div>
          <div className={look.face}><Art name="inventory-small" size={80} /></div>
        </div>
        <Words title={w.gathering(n)} detail={w.pickingUp} />
      </div>
      <div className={look.room} />
    </div>
  );
}

/** Each picture goes from the ring to its own place. The ones whose place is further down the list drop away. */
function land(root: HTMLElement, from: Map<string, DOMRect>) {
  const sheet = root.querySelector<HTMLElement>("[data-sheet]");
  if (!sheet || !from.size || still()) return;
  // The sheet is still sliding up: this is how far it has to go.
  const rise = sheet.getBoundingClientRect().top - (root.getBoundingClientRect().top + sheet.offsetTop);
  const floor = root.getBoundingClientRect().bottom - 110;
  const flying: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>("[data-slot]").forEach((slot) => {
    const was = from.get(slot.dataset.slot!);
    const picture = slot.firstElementChild as HTMLElement | null;
    if (!was || !picture) return;
    const to = picture.getBoundingClientRect();
    const top = to.top - rise;
    const lands = top + to.height < floor;
    const copy = picture.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, { position: "fixed", left: `${was.left}px`, top: `${was.top}px`, zIndex: "6", margin: "0", transformOrigin: "0 0", pointerEvents: "none" });
    root.append(copy);
    flying.push(copy);
    const small = was.width / to.width;
    const end = lands ? { transform: `translate(${to.left - was.left}px, ${top - was.top}px) scale(1)`, opacity: 1 } : { transform: `translate(${(to.left - was.left) / 2}px, ${floor - was.top}px) scale(${small})`, opacity: 0 };
    if (lands) picture.style.visibility = "hidden";
    copy.animate([{ transform: `scale(${small})`, opacity: 1 }, end], { duration: 620, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" }).onfinish = () => (picture.style.removeProperty("visibility"), copy.remove());
  });
  return () => {
    flying.forEach((c) => c.remove());
    root.querySelectorAll<HTMLElement>("[data-slot] > :first-child").forEach((p) => p.style.removeProperty("visibility"));
  };
}

// ───────── Counting ─────────

function Counting({ call, reply, choices, lang, chosen, setChosen, onFix }: { call: Live; reply: CountCallReply; choices: Choice[]; lang: Lang; chosen: boolean | null; setChosen: (open: boolean) => void; onFix: (key: string) => void }) {
  const w = callWords(lang);
  const { items, fresh } = hearNow(reply, call.hearing);
  const n = items.filter(settled).length;
  const left = items.filter((i) => !settled(i));
  const heard = shortHeard(call.hearing || reply.heard);
  /** They named an item: on the screen at once, and out loud if they don't go on. */
  const waits = !fresh.length && reply.ask ? items.find((i) => i.key === reply.asking) : undefined;
  const answer = shortLine(call.spoken || inLanguage(reply.answer || (waits ? reply.ask!.say : ""), lang));
  const say = (c: Choice) => call.say(c.say, c.label);
  const asked = items.find((i) => i.key === reply.asking);
  const odd = items.find((i) => i.odd != null && (!reply.listing || i.key === reply.asking));
  const just = (fresh.length ? items.filter((i) => fresh.includes(i.key)) : reply.heard ? items.filter((i) => settled(i) && i.odd == null && i.said === reply.heard) : []).sort((a, b) => b.at - a.at);
  const question = !fresh.length && (reply.empty || reply.whichSize != null || reply.again != null || !!odd);
  /** "I still need tofu and Thai basil": the list shows them, so it isn't written out. */
  const leftover = !fresh.length && !just.length && !question && reply.rest && !!left.length && /^(?:OK\. )?I still need/.test(reply.answer);
  const greeting = !fresh.length && !reply.heard && !question && !n;
  const checking = !fresh.length && !question && !left.length && reply.checking && !call.hearing;
  /** Picking a count up again starts from the list too, to see what's left. */
  const again = !reply.heard && !question && !!left.length && /^Welcome back/.test(reply.answer);
  const missed = call.signal && call.missed && !call.hearing && !call.muted;
  const open = leftover || (chosen ?? (greeting || again));
  const small = open || undefined;

  const said = heard && (
    <div className="text-center">
      <p className="text-[13px] leading-4 text-[#5f5753]">{w.youSaid}</p>
      <p aria-live="off" className="mt-1 line-clamp-2 text-[16px] leading-6">“{heard}”</p>
    </div>
  );
  const finish = reply.rest && !question && choices[0] && <Button kind="glass" onClick={() => say(choices[0])}>{w.finish}</Button>;
  const latest = [...items].filter((i) => i.count != null).sort((a, b) => b.at - a.at)[0];

  let view;
  let key = "answer";
  if (call.muted) {
    key = "muted";
    view = open ? <Words title={w.mutedTitle} detail={w.mutedWhy} /> : (
      <>
        <div className="mx-auto"><Badged><MicOff size={20} strokeWidth={1.75} /></Badged></div>
        <Words title={w.mutedTitle} detail={w.mutedWhy} />
        <Button kind="dark" onClick={call.mute}>{w.unmute}</Button>
        {latest && <LastCounted i={latest} lang={lang} />}
      </>
    );
  } else if (missed) {
    key = "missed";
    view = <Words title={w.again} detail={w.missed} />;
  } else if (question) {
    const i = odd ?? asked;
    key = `ask ${i?.key} ${reply.answer}`;
    const [a, b] = choices;
    // Two sizes, or add and change, are equal answers. A yes or no has one that carries on.
    const equal = reply.whichSize != null || reply.again != null;
    view = (
      <>
        {i && !reply.empty && !open && <span className={look.big} data-small><Picture name={i.name} size={60} /></span>}
        <Words title={answer} />
        {equal ? <div className={look.two}>{choices.map((c) => <Button key={c.say} kind="dark" onClick={() => say(c)}>{c.label}</Button>)}</div> : a && b && <TwoButtons left={{ label: b.label, onClick: () => say(b) }} right={{ label: a.label, onClick: () => say(a) }} />}
      </>
    );
  } else if (leftover) {
    key = "left";
    view = <Words title={w.left(left.length)} detail={w.leftHow} />;
  } else if (greeting) {
    const [first] = items;
    key = "hello";
    view = <Words title={w.tellMe} detail={first && w.like(`${itemName(first.name, lang).toLowerCase()}, ${amountOf(first, 2, lang)}`)} />;
  } else if (checking) {
    key = "check";
    view = open ? <Words title={w.right} /> : (
      <>
        <div className={look.done}><Ring done={n} total={items.length} word={w.done} of={w.of} /></div>
        <Words title={w.right} />
        <ZonesCard items={items} lang={lang} title={w.today} aside={w.items(items.length)} />
        {choices[0] && <TwoButtons left={{ label: w.check, onClick: () => setChosen(true) }} right={{ label: choices[0].label, onClick: () => say(choices[0]) }} />}
      </>
    );
  } else if (just.length === 1 || (just.length && open)) {
    const [i] = just;
    const [num, unit] = i.na ? [screenWord("na", lang), ""] : numberOf(i, i.count!, lang);
    const was = i.was != null && i.was !== i.count && !fresh.length ? countText(i, i.was) : "";
    key = `one ${just.map((x) => x.key).join()}`;
    view = open ? <Words title={just.length > 2 ? w.items(just.length) : just.map((x) => `${itemName(x.name, lang)}, ${x.na ? screenWord("na", lang).toLowerCase() : amountOf(x, x.count!, lang)}`).join(". ")} /> : (
      <>
        <span className={look.big}><Picture name={i.name} size={84} /></span>
        <h2 className="text-center text-[20px] leading-7 font-medium">{itemName(i.name, lang)}</h2>
        <p className={look.number} aria-live="polite">{was && <s>{was}</s>}{i.na ? <span className="text-[28px]">{num}</span> : <b>{num}</b>}{unit && <span className="text-[20px]">{unit}</span>}</p>
        {answer ? <p className="text-center text-[16px] leading-6 text-[#5f5753]">{answer}</p> : i.size && !i.packs && !i.na && <p className="text-center text-[16px] leading-6 text-[#5f5753]">{w.each(i.size)}</p>}
        {was && <Button kind="glass" className="mx-auto !w-auto min-w-[120px]" onClick={() => call.say("undo", w.undo)}>{w.undo}</Button>}
        {finish}
      </>
    );
  } else if (just.length) {
    key = "some";
    view = (
      <>
        <ItemsCard title={w.just} aside={w.items(just.length)}>
          {just.slice(0, 5).map((i) => <ItemRow key={i.key} picture={<Picture name={i.name} />} title={itemName(i.name, lang)} detail={oneOf(i, lang)} value={i.na ? screenWord("na", lang) : amountOf(i, i.count!, lang)} />)}
        </ItemsCard>
        {answer && <p className="text-center text-[16px] leading-6 text-[#5f5753]">{answer}</p>}
        {finish}
      </>
    );
  } else {
    const missing = /\b(?:on (?:the|today's) list)\b/i.test(reply.answer);
    if (waits) key = `how many ${waits.key}`;
    view = (
      <>
        {waits && !open && <span className={look.big}><Picture name={waits.name} size={84} /></span>}
        <Words title={answer || (n ? w.counted(n, items.length) : w.tellMe)} />
        {missing && !open && <Button kind="dark" onClick={() => setChosen(true)}>{w.pick}</Button>}
        {finish}
      </>
    );
  }

  return (
    <>
      <div className={look.middle} data-open={small}>
        {!open && !checking && !missed && said}
        {!call.signal && <p role="status" className="mt-2 rounded-[12px] bg-[#fff3d6] px-3 py-2 text-center text-[15px] leading-5 text-[#6b4a00]">{w.noSignal}. {w.keep}</p>}
        <div key={key} aria-live="polite" className={open ? `flex flex-col gap-3 ${look.swap}` : `${look.centre} ${look.swap}`}>{view}</div>
        {open && heard && !greeting && !leftover && !question && <p className="mt-1 truncate text-center text-[15px] leading-6 text-[#5f5753]">{w.youSaid} “{heard}”</p>}
        {!open && !checking && (
          <button type="button" aria-label={`${w.counted(n, items.length)}. ${w.show}`} onClick={() => setChosen(true)} className="mx-auto flex min-h-11 shrink-0 items-center gap-1 px-4 text-[16px] font-medium">
            {w.counted(n, items.length)}<ChevronUp size={20} className="text-[#b84a06]" aria-hidden />
          </button>
        )}
        {!open && <div className={look.room} />}
      </div>
      {open && (
        <section data-sheet className={look.sheet} aria-label={w.counted(n, items.length)}>
          <div className="flex h-14 shrink-0 items-center justify-between px-4">
            <h2 className="text-[16px] font-medium">{w.counted(n, items.length)}</h2>
            {!leftover && <button type="button" onClick={() => setChosen(false)} className="flex min-h-11 items-center gap-1 text-[16px] font-medium text-[#b84a06]">{w.hide}<ChevronDown size={20} aria-hidden /></button>}
          </div>
          <ListOf items={leftover ? left : items} asking={question ? (odd ?? asked)?.key : (just[0] ?? waits)?.key} lang={lang} onFix={onFix} foot={leftover ? finish : reply.listing && n > 0 && choices[0] && !question ? <Button kind="glass" onClick={() => say(choices[0])}>{reply.rest ? w.finish : w.all}</Button> : null} pinned={leftover} />
          <div className={look.fade} aria-hidden />
          {leftover && <div className="absolute inset-x-4 z-[3]" style={{ bottom: "calc(max(env(safe-area-inset-bottom), 24px) + 92px)" }}>{finish}</div>}
        </section>
      )}
    </>
  );
}

const LastCounted = ({ i, lang }: { i: CountCallItem; lang: Lang }) => <ItemsCard title={callWords(lang).last}><ItemRow picture={<Picture name={i.name} />} title={itemName(i.name, lang)} detail={oneOf(i, lang)} value={amountOf(i, i.count!, lang)} /></ItemsCard>;

/** How far each place is. */
export function ZonesCard({ items, lang, title, aside }: { items: CountCallItem[]; lang: Lang; title: string; aside: string }) {
  const w = callWords(lang);
  return (
    <ItemsCard title={title} aside={aside}>
      {zonesOf(items).map((z) => {
        const got = z.items.filter(settled).length;
        return <ItemRow key={z.zone} picture={<Picture name={z.items[0].name} />} title={zoneName(z.zone, lang)} value={got === z.items.length ? w.items(got) : w.of(got, z.items.length)} tick={got === z.items.length} />;
      })}
    </ItemsCard>
  );
}

/** Every item by where it's kept, with its number once it's counted. It scrolls to the one being talked about. */
function ListOf({ items, asking, lang, onFix, foot, pinned }: { items: CountCallItem[]; asking?: string; lang: Lang; onFix: (key: string) => void; foot: React.ReactNode; pinned: boolean }) {
  const list: RefObject<HTMLDivElement | null> = useRef(null);
  useEffect(() => {
    if (!asking) return;
    list.current?.querySelector(`[data-key="${CSS.escape(asking)}"]`)?.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
  }, [asking]);
  return (
    <div ref={list} className={look.items} data-foot={pinned || undefined}>
      {zonesOf(items).map((z) => (
        <div key={z.zone} role="group" aria-label={`${z.zone}${z.done ? ", done" : ""}`} className="mb-6">
          <h3 className="mb-3 flex items-center gap-1 text-[14px] leading-5 font-medium text-[#5f5753]">{zoneName(z.zone, lang)}{z.done && <Check size={14} strokeWidth={2.5} className="text-[#2f7d43]" aria-hidden />}</h3>
          <div className={look.grid}>
            {z.items.map((i) => {
              const n = i.count ?? i.odd;
              return (
                <button key={i.key} type="button" data-key={i.key} className={look.item} onClick={() => onFix(i.key)} aria-label={i.na ? `${i.name}, not today. Change it` : n == null ? `${i.name}, not counted yet. Type it` : `Change ${i.name}, ${countText(i, n)}${i.odd != null ? ", KoreFi will check this one" : ""}`}>
                  <span className={look.slot} data-slot={i.name} data-now={i.key === asking || undefined} data-na={i.na || undefined}>
                    <Picture name={i.name} size={42} />
                    {n != null && <span className={look.count} data-odd={i.odd != null || undefined}>{countText(i, n)}</span>}
                  </span>
                  <span className="text-[13px] leading-4 font-medium">{itemName(i.name, lang)}</span>
                  <span className="text-[12px] leading-4 text-[#5f5753]">{i.na ? screenWord("na", lang) : oneOf(i, lang)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!pinned && foot}
    </div>
  );
}

// ───────── Typing, with the call still on ─────────

/** The language and the models, from the typing screen. KoreFi doesn't listen while it's open. */
function Settings({ onClose }: { onClose: () => void }) {
  const [picking, setPicking] = useState<ModelKind | "language" | null>(null);
  const back = () => setPicking(null);
  if (picking === "language") return <LanguagePicker onClose={back} />;
  if (picking) return <ModelPicker kind={picking} onClose={back} />;
  return (
    <Sheet title="Call settings" detail="A new language or voice model starts on your next call" onClose={onClose}>
      <div className={css.rows}>
        <Row icon={Languages} title="Count language" value={langName()} muted onClick={() => setPicking("language")} />
        <Row icon={AudioLines} title="Voice model" value={modelName("voice")} muted onClick={() => setPicking("voice")} />
        <Row icon={Sparkles} title="Chat model" value={modelName("chat")} muted onClick={() => setPicking("chat")} />
      </div>
    </Sheet>
  );
}

function Typing({ log, lang, onSend, onHold, onBack }: { log: Turn[]; lang: Lang; onSend: (text: string) => void; onHold: (held: boolean) => void; onBack: () => void }) {
  const [settings, setSettings] = useState(false);
  const show = (on: boolean) => (onHold(on), setSettings(on));
  const w = callWords(lang);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log.length]);
  const send = () => {
    if (!text.trim()) return;
    onSend(text.trim());
    setText("");
  };
  return (
    <>
      <div className={look.on}>{w.callOn}<button type="button" onClick={onBack}>{w.back}</button></div>
      <div className={staff.scroll}>
        <div className={staff.thread} style={{ paddingTop: 72 }} aria-live="polite">
          {log.map((m, i) => (
            <Fragment key={i}>
              <div className={m.you ? staff.mine : staff.from}><div className={staff.said}>{m.text}<span className="inline-block h-px w-16" /><span className={staff.time}>{clock(m.at)}</span></div></div>
            </Fragment>
          ))}
          <div ref={end} />
        </div>
      </div>
      <form className={`${staff.composer} px-4 pt-1.5`} style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }} onSubmit={(e) => (e.preventDefault(), send())}>
        <RoundButton aria-label="Change the language or model" onClick={() => show(true)}><Plus size={22} /></RoundButton>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={w.itemNumber} aria-label={w.itemNumber} autoComplete="off" enterKeyHint="send" maxLength={500} />
        <button type="submit" aria-label="Send" disabled={!text.trim()} className={`${css.round} ${staff.black} disabled:opacity-40`}><ArrowUp size={22} /></button>
      </form>
      {settings && <Settings onClose={() => show(false)} />}
    </>
  );
}

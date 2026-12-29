"use client";
// Pop-ups of the stock count: changing a number, choosing KoreFi's voice, and choosing the models.

import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { countText, type CountCallItem } from "@/lib/moncafe/countCall";
import { gramsIn, gramsText, type Packs } from "@/lib/moncafe/inventory";
import { DEFAULT_VOICE, VOICES, type VoiceId } from "@/lib/moncafe/countVoices";
import { langId, LANGS, type Lang } from "@/lib/moncafe/languages";
import { CHAT_MODELS, chatModelId, HEARINGS, hearingId, type Model } from "@/lib/moncafe/models";
import { Button, css, Notice, RoundButton, Sheet } from "./phoneParts";
import { loadBank, playLines } from "./voiceBank";

const VOICE_KEY = "kf-count-voice";
export const keptVoice = (): VoiceId => {
  try {
    return VOICES.find((v) => v.id === localStorage.getItem(VOICE_KEY))?.id ?? DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
};
export const keepVoice = (id: VoiceId) => {
  try {
    localStorage.setItem(VOICE_KEY, id);
  } catch {} // Private browsing: it lasts until the page closes.
};
const kept = <T extends string>(key: string, id: (v: unknown) => T): T => {
  try {
    return id(localStorage.getItem(key));
  } catch {
    return id(null);
  }
};
const MODELS = {
  voice: { key: "kf-voice-model", title: "Voice model", detail: "What hears you on calls and in voice notes", list: HEARINGS as Model[] },
  chat: { key: "kf-chat-model", title: "Chat model", detail: "What answers your questions", list: CHAT_MODELS as Model[] },
};
export type ModelKind = keyof typeof MODELS;
export const keptHearing = () => kept(MODELS.voice.key, hearingId);
export const keptChatModel = () => kept(MODELS.chat.key, chatModelId);
const LANG_KEY = "kf-count-language";
export const keptLang = (): Lang => kept(LANG_KEY, langId);
export const langName = () => LANGS.find((l) => l.id === keptLang())!.name;
const LAST_KEY = "kf-last-count";
/** The last finished count at this outlet, so a big change is noticed. */
export const lastCount = (outlet: string): string => {
  try {
    const l = JSON.parse(localStorage.getItem(LAST_KEY) ?? "null") as { outlet: string; counts: Record<string, number> } | null;
    return l?.outlet === outlet ? JSON.stringify(l.counts) : "";
  } catch {
    return "";
  }
};
export const keepLastCount = (outlet: string, items: CountCallItem[]) => {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ outlet, counts: Object.fromEntries(items.flatMap((i) => (i.count == null ? [] : [[i.key, i.count]]))) }));
  } catch {} // Private browsing: the next count has nothing to compare with.
};
const keptModel = (kind: ModelKind): string => (kind === "voice" ? keptHearing() : keptChatModel());
export const modelName = (kind: ModelKind) => MODELS[kind].list.find((m) => m.id === keptModel(kind))!.name;
export const voiceName = (id: VoiceId) => VOICES.find((v) => v.id === id)!.name;

const tidy = (n: number) => Math.max(0, Math.round(n * 100) / 100);
const num = (t: string) => (t.trim() === "" ? NaN : Number(t));

function Stepper({ label, value, onChange, big }: { label: string; value: string; onChange: (v: string) => void; big?: boolean }) {
  const step = (d: number) => onChange(String(tidy((Number(value) || 0) + d)));
  return (
    <div className="flex items-center justify-between">
      <RoundButton aria-label={`${label}: one less`} className={css.big} onClick={() => step(-1)}>
        <Minus size={24} />
      </RoundButton>
      <label className="flex flex-col items-center">
        <input value={value} onChange={(e) => onChange(e.target.value.replace(",", "."))} onFocus={(e) => e.target.select()} inputMode="decimal" className={`w-40 bg-transparent text-center leading-tight font-medium text-[#1f1c1a] outline-none ${big ? "text-[48px]" : "text-[36px]"}`} />
        <span className="text-[14px] text-[#6f6f6f]">{label}</span>
      </label>
      <RoundButton aria-label={`${label}: one more`} className={css.big} onClick={() => step(1)}>
        <Plus size={24} />
      </RoundButton>
    </div>
  );
}

type FixProps = { item: CountCallItem; items: CountCallItem[]; onClose: () => void; onSave: (key: string, qty: number | "na", to: string, packs?: Packs) => void };
export const Fix = (p: FixProps) => (p.item.packs ? <FixPacks {...p} packs={p.item.packs} /> : <FixOne {...p} />);

/** For what comes in more than one pack size: how many of each, and what that weighs. */
function FixPacks({ item, packs, onClose, onSave }: FixProps & { packs: NonNullable<CountCallItem["packs"]> }) {
  const { sizes, per, now } = packs;
  const others = Object.keys(now).filter((g) => !sizes.includes(Number(g)) && now[g]);
  const [n, setN] = useState<Record<string, string>>(() => Object.fromEntries([...sizes.map(String), ...others].map((g) => [g, String(now[g] ?? 0)])));
  const [last, setLast] = useState(String(sizes[0]));
  const [adding, setAdding] = useState(false);
  const [other, setOther] = useState("");
  const all: Packs = Object.fromEntries(Object.entries(n).filter(([, v]) => Number(v)).map(([g, v]) => [g, Number(v)]));
  const good = Object.values(n).every((v) => num(v) >= 0);
  const grams = good ? gramsIn(all) : NaN;
  const set = (g: string, v: string) => (setLast(g), setN((x) => ({ ...x, [g]: v })));
  const size = Number(other);
  const sizeOk = Number.isInteger(size) && size > 0 && size <= 50_000;
  const add = () => {
    if (!(String(size) in n)) set(String(size), "1");
    setAdding(false);
    setOther("");
  };
  const about = [item.place, item.low != null && `Minimum ${countText(item, item.low)}`, item.said && `KoreFi heard “${item.said}”`].filter(Boolean).join(". ");
  return (
    <Sheet title={item.name} detail={about || undefined} onClose={onClose}>
      {Object.keys(n).sort((a, b) => Number(b) - Number(a)).map((g) => <Stepper key={g} label={`${gramsText(Number(g))} g packs`} value={n[g]} onChange={(v) => set(g, v)} />)}
      {adding ? (
        <form className="flex items-end gap-2" onSubmit={(e) => (e.preventDefault(), sizeOk && add())}>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[14px] text-[#6f6f6f]">
            Grams in one pack
            <input autoFocus value={other} onChange={(e) => setOther(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="h-12 w-full rounded-[14px] border border-[#e9e5e2] bg-white px-3.5 text-[16px] text-[#1f1c1a]" />
          </label>
          <button type="submit" disabled={!sizeOk} className={`${css.choice} h-12 disabled:opacity-50`}>Add</button>
        </form>
      ) : (
        <div className="flex justify-center gap-2">
          {([["Add a quarter", "+ ¼", 0.25], ["Add a half", "+ ½", 0.5]] as const).map(([label, text, d]) => (
            <button key={d} type="button" aria-label={`${label} of a ${gramsText(Number(last))} g pack`} onClick={() => set(last, String(tidy((Number(n[last]) || 0) + d)))} className={css.choice}>{text}</button>
          ))}
          <button type="button" onClick={() => setAdding(true)} className={css.choice}>Another size</button>
        </div>
      )}
      <p aria-live="polite" className="text-center text-[15px] text-[#6f6f6f]">{good ? `${gramsText(grams)} g in all` : "Type a number for each size"}</p>
      <Button kind="dark" disabled={!good || adding} onClick={() => onSave(item.key, grams / per, item.key, all)}>Save</Button>
      {!item.na && <Button kind="glass" onClick={() => onSave(item.key, "na", item.key)}>Not today</Button>}
    </Sheet>
  );
}

/** Set one number: cases and singles together, halves and quarters, and which item it was for. */
function FixOne({ item, items, onClose, onSave }: FixProps) {
  const now = item.count ?? item.odd ?? 0;
  const [to, setTo] = useState(item.key);
  const target = items.find((i) => i.key === to)!;
  const [cases, setCases] = useState(String(item.pack > 1 ? Math.floor(now / item.pack) : 0));
  const [n, setN] = useState(String(item.pack > 1 ? tidy(now % item.pack) : now));
  // "Milk" or "croissants" could have been either one.
  const word = (i: CountCallItem) => i.name.toLowerCase().split(" ").at(-1);
  const alike = items.filter((i) => word(i) === word(item));
  const packed = target.pack > 1;
  const pick = (i: CountCallItem) => {
    // The same amount, in the other item's cases.
    const all = (Number(cases) || 0) * (packed ? target.pack : 0) + (Number(n) || 0);
    setCases(String(i.pack > 1 ? Math.floor(all / i.pack) : 0));
    setN(String(i.pack > 1 ? tidy(all % i.pack) : tidy(all)));
    setTo(i.key);
  };
  const qty = tidy(num(n) + (packed ? num(cases) * target.pack : 0));
  const good = Number.isFinite(qty) && num(n) >= 0 && (!packed || num(cases) >= 0);
  const units = target.units || "each";
  const singles = units[0].toUpperCase() + units.slice(1);
  const about = [target.place, target.size && `1 ${target.unit || "each"} = ${target.size}`, target.low != null && `Minimum ${target.low}`, item.said && `KoreFi heard “${item.said}”`].filter(Boolean).join(". ");
  return (
    <Sheet title={target.name} detail={about || undefined} onClose={onClose}>
      {packed && <Stepper label={`Cases of ${target.pack}`} value={cases} onChange={setCases} />}
      <Stepper label={packed ? `Loose ${target.units}`.trim() : singles} value={n} onChange={setN} big={!packed} />
      {target.unit && (
        <div className="flex justify-center gap-2">
          {([["Add a quarter", "+ ¼", 0.25], ["Add a half", "+ ½", 0.5]] as const).map(([label, text, d]) => (
            <button key={d} type="button" aria-label={label} onClick={() => setN(String(tidy((Number(n) || 0) + d)))} className={css.choice}>{text}</button>
          ))}
        </div>
      )}
      {packed && good && <p className="text-center text-[15px] text-[#6f6f6f]">{qty} {target.units} in all</p>}
      {alike.length > 1 && <Choices label="Which item?" options={alike.map((i) => [i.name, to === i.key, () => pick(i)])} />}
      <Button kind="dark" disabled={!good} onClick={() => onSave(item.key, qty, to)}>Save</Button>
      {!item.na && <Button kind="glass" onClick={() => onSave(item.key, "na", item.key)}>Not today</Button>}
    </Sheet>
  );
}

/** Tap a voice to choose it and hear it. */
export function VoicePicker({ who, onPick, onClose }: { who: VoiceId; onPick: (id: VoiceId) => void; onClose: () => void }) {
  const ctx = useRef<AudioContext | null>(null);
  const sounds = useRef<AudioBufferSourceNode[]>([]);
  const latest = useRef<VoiceId | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(
    () => () => {
      latest.current = null;
      void ctx.current?.close();
      ctx.current = null;
    },
    [],
  );
  const pick = async (id: VoiceId) => {
    onPick(id);
    latest.current = id;
    setFailed(false);
    sounds.current.forEach((s) => s.stop());
    sounds.current = [];
    // Made inside the tap, or phones keep it silent.
    const c = (ctx.current ??= new AudioContext());
    void c.resume();
    try {
      const bank = await loadBank(c, id);
      if (latest.current === id) sounds.current = playLines(c, bank, ["Hi Nora.", "Tell me what you have, in any order."]).sounds;
    } catch {
      if (latest.current === id) setFailed(true);
    }
  };
  return (
    <Sheet title="KoreFi’s voice" detail="Tap one to choose it and hear it" onClose={onClose}>
      <div role="group" aria-label="Voices" className={css.rows}>
        {VOICES.map((v) => (
          <button key={v.id} type="button" aria-pressed={who === v.id} onClick={() => pick(v.id)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[15px] leading-[1.4] font-medium">{v.name}</span>
              <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{v.detail}</span>
            </span>
            {who === v.id && <Check size={18} className="shrink-0 text-[#f76808]" aria-hidden />}
          </button>
        ))}
      </div>
      {failed && <Notice title="That voice didn’t play" detail="Check your connection, then tap it again" />}
      <Button kind="dark" onClick={onClose}>Done</Button>
    </Sheet>
  );
}

/** The language KoreFi starts a count in. It changes by itself when they speak another one of these. */
export function LanguagePicker({ onClose }: { onClose: () => void }) {
  const [lang, setLang] = useState(keptLang);
  const pick = (id: Lang) => {
    setLang(id);
    try {
      localStorage.setItem(LANG_KEY, id);
    } catch {} // Private browsing: English stays.
  };
  return (
    <Sheet title="Count language" detail="KoreFi also follows you if you switch while counting" onClose={onClose}>
      <div role="group" aria-label="Count language" className={css.rows}>
        {LANGS.map((l) => (
          <button key={l.id} type="button" lang={l.id} aria-pressed={lang === l.id} onClick={() => pick(l.id)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[15px] leading-[1.4] font-medium">{l.name}</span>
              {l.name !== l.detail && <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{l.detail}</span>}
            </span>
            {lang === l.id && <Check size={18} className="shrink-0 text-[#f76808]" aria-hidden />}
          </button>
        ))}
      </div>
      <Button kind="dark" onClick={onClose}>Done</Button>
    </Sheet>
  );
}

/** The voice or the chat model. A paid one can only be chosen once its key is on the server. */
export function ModelPicker({ kind, onClose }: { kind: ModelKind; onClose: () => void }) {
  const { key, title, detail, list } = MODELS[kind];
  const [model, setModel] = useState(() => keptModel(kind));
  const [keys, setKeys] = useState<Record<string, boolean> | "checking" | "failed">("checking");
  const pick = (id: string) => {
    setModel(id);
    try {
      localStorage.setItem(key, id);
    } catch {} // Private browsing: the free one stays.
  };
  useEffect(() => {
    let open = true;
    fetch("/api/moncafe/count-call/voice")
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, boolean>>) : Promise.reject()))
      .then(
        (k) => {
          if (!open) return;
          setKeys(k);
          const needs = list.find((m) => m.id === keptModel(kind))?.needs;
          if (needs && !k[needs]) pick("free"); // The key was taken away.
        },
        () => open && setKeys("failed"),
      );
    return () => {
      open = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);
  return (
    <Sheet title={title} detail={detail} onClose={onClose}>
      <div role="group" aria-label={title} className={css.rows}>
        {list.map((m) => {
          const why = !m.needs ? "" : keys === "checking" ? "Checking" : keys === "failed" ? "Couldn’t check. Try again later." : keys[m.needs] ? "" : "Not set up yet";
          return (
            <button key={m.id} type="button" aria-pressed={model === m.id} disabled={!!why} onClick={() => pick(m.id)} className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left">
              <span className="flex flex-1 flex-col gap-0.5">
                <span className={`text-[15px] leading-[1.4] font-medium ${why ? "text-[#6f6f6f]" : ""}`}>{m.name}</span>
                <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{why || m.detail}</span>
              </span>
              <span className="shrink-0 text-[15px] text-[#6f6f6f]">{m.price}</span>
              <span className="w-[18px] shrink-0">{model === m.id && <Check size={18} className="text-[#f76808]" aria-hidden />}</span>
            </button>
          );
        })}
      </div>
      <Button kind="dark" onClick={onClose}>Done</Button>
    </Sheet>
  );
}

const Choices = ({ label, options }: { label: string; options: [string, boolean, () => void][] }) => (
  <div role="group" aria-label={label} className="flex flex-col gap-2">
    <p className="text-[14px] text-[#6f6f6f]">{label}</p>
    <div className="flex flex-wrap gap-2">
      {options.map(([text, on, pick]) => (
        <button key={text} type="button" aria-pressed={on} onClick={pick} className={css.choice}>
          {text}
        </button>
      ))}
    </div>
  </div>
);

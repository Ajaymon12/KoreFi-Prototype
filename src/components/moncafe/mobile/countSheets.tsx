"use client";
// Two pop-ups of the stock count: changing a number, and choosing KoreFi's voice.

import { useEffect, useRef, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import type { CountCallItem } from "@/lib/moncafe/countCall";
import { DEFAULT_VOICE, VOICES, type VoiceId } from "@/lib/moncafe/countVoices";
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
export const voiceName = (id: VoiceId) => VOICES.find((v) => v.id === id)!.name;

/** Change one number: the amount, singles or cases, and which item it was for. */
export function Fix({ item, items, onClose, onSave }: { item: CountCallItem; items: CountCallItem[]; onClose: () => void; onSave: (key: string, qty: number, to: string) => void }) {
  const [n, setN] = useState(String(item.count ?? 0));
  const [cases, setCases] = useState(false);
  const [to, setTo] = useState(item.key);
  const target = items.find((i) => i.key === to)!;
  // "Milk" or "croissants" could have been either one.
  const word = (i: CountCallItem) => i.name.toLowerCase().split(" ").at(-1);
  const alike = items.filter((i) => word(i) === word(item));
  const qty = Number(n);
  const good = n.trim() !== "" && Number.isFinite(qty) && qty >= 0;
  const step = (d: number) => setN(String(Math.max(0, Math.round(((Number(n) || 0) + d) * 10) / 10)));
  const singles = target.units ? target.units[0].toUpperCase() + target.units.slice(1) : "Each";
  return (
    <Sheet title={target.name} detail={item.said ? `KoreFi heard “${item.said}”` : undefined} onClose={onClose}>
      <div className="flex items-center justify-between">
        <RoundButton aria-label="One less" className={css.big} onClick={() => step(-1)}>
          <Minus size={24} />
        </RoundButton>
        <input value={n} onChange={(e) => setN(e.target.value.replace(",", "."))} onFocus={(e) => e.target.select()} inputMode="decimal" aria-label="How many" className="w-40 bg-transparent text-center text-[48px] leading-tight font-medium text-[#1f1c1a] outline-none" />
        <RoundButton aria-label="One more" className={css.big} onClick={() => step(1)}>
          <Plus size={24} />
        </RoundButton>
      </div>
      {target.pack > 1 && (
        <Choices label="Counted in" options={[[singles, !cases, () => setCases(false)], [`Cases of ${target.pack}`, cases, () => setCases(true)]]} />
      )}
      {alike.length > 1 && <Choices label="Which item?" options={alike.map((i) => [i.name, to === i.key, () => setTo(i.key)])} />}
      <Button kind="dark" disabled={!good} onClick={() => onSave(item.key, cases && target.pack > 1 ? qty * target.pack : qty, to)}>Save</Button>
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
      if (latest.current === id) sounds.current = playLines(c, bank, ["Hi Nora.", "Let's count Hyde Park.", "How many gallons of whole milk?"]).sounds;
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

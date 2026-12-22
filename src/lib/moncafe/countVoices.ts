// The voices KoreFi can count stock in. Each one's lines are recorded once (scripts/moncafe-count-voices.py) and kept in
// public/phone/voices: one sound file, and where each sentence is in it. That's quick, free, and always the same voice.
// A sentence with no recording (another name or item) is read live instead: see mobile/countVoice.

export const VOICES = [
  { id: "aoede", name: "Aoede", detail: "Light and easy" },
  { id: "sulafat", name: "Sulafat", detail: "Warm" },
  { id: "achird", name: "Achird", detail: "Friendly" },
  { id: "heart", name: "Heart", detail: "Clear and calm" },
  { id: "bella", name: "Bella", detail: "Bright" },
] as const;
export type VoiceId = (typeof VOICES)[number]["id"];
export const DEFAULT_VOICE: VoiceId = "aoede";

const sentences = (t: string) => t.split(/(?<=[.?!])\s+/).filter(Boolean);

/** What's said for a line on the screen, a sentence at a time. Numbers and lists are on the screen, so they aren't said. */
export function spokenLines(answer: string): string[] {
  return sentences(
    answer
      .replace(/[\d.,]+ (?:\w+ of )?([^.?]+)\? You usually have up to [\d.,]+\. Is that right\?/, "That's a lot of $1. Is it right?")
      // What a zone is missing is said by name: they're standing in front of it.
      .replace(/(?<!, )I still need [^.]+\./, "I still need a few more.")
      .replace(/I can't turn .+? into [^.]+\./, "I can't use that unit.")
      .replace(/(?:^|(?<=[.?] ))[^.?]+ isn't on the list\./, "That isn't on the list.")
      .replace(/Is [\d.,]+ for [^?]+\?/g, "Which one is that number for?")
      // KoreFi can't hear while it talks, so this is short; what it comes to is on the screen.
      .replace(/^That's [\d.]+ .+?\.(?= |$)/, "Got it.")
      .replace(/Changed .+? to [^?]+?\.(?= |$)/, "Changed it.")
      .replace(/Send me .+ when you can\./, "Send me the rest when you can."),
  );
}

/** Everything to record for a list of items. `person` is the practice count's. */
export function linesToRecord(items: { name: string; units: string; /** Has a usual amount, so it can be too many. */ usual: boolean }[], person: string): string[] {
  const each = items.flatMap(({ name, units, usual }) => {
    const n = name.toLowerCase();
    return [units ? `How many ${units} of ${n}?` : `How many ${n}?`, `And ${n}?`, units ? `And ${n}, how many ${units}?` : `And how many ${n}?`, ...(usual ? [`That's a lot of ${n}.`] : [])];
  });
  return [
    `Hi ${person}.`, `Welcome back, ${person}.`, "Tell me what you have, in any order.", "Tell me the rest, in any order.", ...each,
    "OK.", "Got it.", "Changed it.", "Is it right?", "That's everything.", "Does it all look right?", "Is everything else right?",
    "Which one is wrong?", "Say the item and the right number.", "Which item is that for?", "Which one is that number for?", "Say the name with the number.",
    "I heard more than one number.", "Sorry, I didn't catch that.", "OK, we'll come back to it.", "I still need a few more.", "Or say finish.",
    "I can't use that unit.", "That isn't on the list.", "OK, I've saved what you counted.", "Send me the rest when you can.",
    `Thanks, ${person}.`, "The count is done, and your manager gets the order next.", "Bye.",
  ];
}

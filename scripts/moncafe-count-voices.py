# Packs the stock count's recorded voices: one clip per sentence → public/phone/voices/<voice>.mp3, and <voice>.json
# saying where each sentence is ({ "Got it.": [start, seconds] }). The voices are listed in src/lib/moncafe/countVoices.ts.
#
# The clips are <folder>/<voice>/<n>.wav, 24 kHz mono, numbered as in lines.json (the output of linesToRecord):
#  - aoede, sulafat, achird: gemini-3.8-flash-tts, its voices of the same names, style "relaxed and friendly, like a
#    coworker on a quick phone call". The free plan reads few requests a day, so all the lines go in two requests with
#    " <long pause>\n" between them, cut at the longest silences. Check the cuts by listening or with Whisper.
#  - heart, bella: Kokoro (af_heart, af_bella), one line at a time, on this computer.
# Run: uv run --with numpy --with soundfile python scripts/moncafe-count-voices.py <folder> <lines.json>   (needs ffmpeg)
import json, os, subprocess, sys, tempfile
import numpy as np, soundfile as sf

folder, lines = sys.argv[1], json.load(open(sys.argv[2]))
out = os.path.join(os.path.dirname(__file__), "../public/phone/voices")
os.makedirs(out, exist_ok=True)
RATE = 24000
gap = np.zeros(int(RATE * 0.25))
for voice in sorted(os.listdir(folder)):
    sound, at, where = [gap], len(gap), {}
    for n, line in enumerate(lines):
        x, rate = sf.read(f"{folder}/{voice}/{n}.wav")
        assert rate == RATE and x.ndim == 1, (voice, n)
        # Only the words, with a little room so soft starts and ends aren't clipped.
        loud = np.flatnonzero(np.abs(x) > 0.008)
        x = x[max(0, loud[0] - 960) : loud[-1] + 1920].copy()
        x[:120] *= np.linspace(0, 1, 120)
        x[-480:] *= np.linspace(1, 0, 480)
        where[line] = [round(at / RATE, 3), round(len(x) / RATE, 3)]
        sound += [x, gap]
        at += len(x) + len(gap)
    x = np.concatenate(sound)
    # The voices are equally loud.
    x *= 0.09 / np.sqrt(np.mean(x[np.abs(x) > 0.008] ** 2))
    with tempfile.TemporaryDirectory() as d:
        sf.write(f"{d}/all.wav", np.clip(x, -0.98, 0.98), RATE, subtype="PCM_16")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", f"{d}/all.wav", "-c:a", "libmp3lame", "-b:a", "64k", f"{out}/{voice}.mp3"], check=True)
    json.dump(where, open(f"{out}/{voice}.json", "w"), indent=1)
    print(voice, len(where), "lines", round(at / RATE), "s")

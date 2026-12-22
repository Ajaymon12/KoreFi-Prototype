# Schedule agent 2: demo video script

Length: about 1:58. Voiceover is about 245 words, a calm pace of 125–130 words a minute.
Format: screen recording of KoreFi (web) and Telegram, with voiceover. Telegram is the phone mirror or Telegram Desktop.

## Shot list

| # | Time | On screen | Voiceover | Caption |
|---|---|---|---|---|
| 1 | 0:00–0:08 | Staff schedule dashboard (finished week), slow zoom | "Writing the rota takes ten minutes. Chasing people to work it takes all week. Our Schedule agent does the chasing." | **Schedule agent** |
| 2 | 0:08–0:18 | `/agent?id=schedule-2` Overview, then the Workflow tab with its 5 stage cards | "Every Thursday it runs five stages: get staff, build the schedule, send it to the manager, invite staff, chase replies." | Runs every Thursday, 8 AM |
| 3 | 0:18–0:30 | **Run now** → chat asks for the staff file → scheduling-app chips → drop the CSV/Excel | "It works with any scheduling app. If none is connected, it asks in chat, and I send our staff file." | 7shifts, Homebase… or a file |
| 4 | 0:30–0:40 | The Staff schedule dashboard beside the chat fills in, then the insights | "In seconds, next week is built for every outlet within hours and labor limits. Gaps and overtime risk are flagged first." | No overtime |
| 5 | 0:40–0:50 | Telegram, manager chat (Elena): the week message → tap **Invite staff** | "Staff see nothing until a person has checked it. Elena, the manager, gets the week on Telegram and taps Invite staff." | A person checks first |
| 6 | 0:50–1:02 | Split screen: Nora's bot → **Yes**. Tessa's bot → **Can't make Sat** | "Everyone gets their own shifts. Nora confirms. Tessa can't make Saturday, so the agent finds cover itself: the next person who can take it without overtime." | Cover chased automatically |
| 7 | 1:02–1:14 | Cover ask with the 📝 team-note line, then the 🚗 ride cost on the button | "It follows the manager's own notes on the team. If nobody at this store is free, it borrows from a nearby one and shows the ride cost." | Your judgment, plus the ride cost |
| 8 | 1:14–1:24 | Leo's chat stays silent, 2-minute timer, then the phone rings. Play 3 s of the call audio | "Leo hasn't answered. After two minutes, he gets a real phone call." | Real call after 2 min |
| 9 | 1:24–1:34 | Manager chat: the invite summary with its **fill** button | "When replies close, Elena gets one summary: who's confirmed, what's covered, who's still silent, and the best person for any open shift." | One summary |
| 10 | 1:34–1:48 | Manager sends `Simulate late arrival for Leo` in the Agent1 chat: text at +5, call at +15, no-show and cover at +20. Cut to the **Today** board | "On the day, if Leo is late, he's texted at five minutes and called at fifteen. At twenty minutes cover is already being chased, and the Today board shows it all." | Late? Text, call, cover |
| 11 | 1:48–1:58 | Back on the agent page: **Publish**, the "Runs on its own" switch turns on. Logo end card | "Publish once and it runs every week. Your managers stop chasing staff." | **KoreFi** |

If the video runs long, cut shot 7 first (−12 s), then shorten shot 2 to the stage cards only (−5 s).

## Before recording

- [ ] **Real calls:** `TWILIO_VOICE_FROM` (a number that can make voice calls) is missing from `.env.local`, so the call failed in the 2026-12-09 run. Add it. Set `MONCAFE_CALL_TO` to the phone you're filming.
- [ ] Hands-on mode: in each of the Nora, Tessa and Leo bot chats, press **Start** once before recording.
- [ ] Have the staff CSV ready on the desktop (from `scripts/moncafe-7shifts-workbook.ts`).
- [ ] Reset the week so the dashboard starts empty for shot 4.
- [ ] Record each shot as a separate clip. The waits (2 minutes for replies, the late-arrival ladder) are cut or sped up in the edit.
- [ ] The manager's `Summary` command sends the summary again if shot 9 needs a retake.
- [ ] Hide personal notifications, use a clean browser profile, and set the window to 1920×1080.

## Edit notes

- Mark every speed-up with a small "2 min later" or "×10" tag, so nobody thinks the timing was faked.
- Duck the music under the voiceover. Bring it back up under the phone call in shot 8.
- Keep captions on: many people watch with the sound off.

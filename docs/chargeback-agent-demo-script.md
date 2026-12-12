# Chargeback recovery agent (Mon' Cafe): demo video script

Length: about 2:00. The voiceover is about 250 words, read at a calm 125–130 words a minute.
Format: the same style as the Schedule and Inventory agent videos. KoreFi orange backdrop, a "STEP n" title on the left, white callout cards pointing at the key line, and a KoreFi logo end card. The owner's phone (WhatsApp) and the KoreFi web app, side by side where a shot needs both.

**Account:** Mon' Cafe (account id `moncafe`), 10 outlets. Mon' Cafe's agents normally use Telegram. **This demo uses WhatsApp instead**, because that's where customers' owners already are. This is the real engine, not a fixed sample week. The flow reads the chargebacks, an AI writes "What stands out", and the message really sends.

**The story:** restaurant owners don't have time to log into three delivery apps. They connect them once, in a couple of minutes. From then on, KoreFi brings the week to them on WhatsApp. If they want to ask something or change what they get, they reply on WhatsApp in plain words. The dashboard has the same chat beside it. The owner never files a dispute: KoreFi's team files every one.

**Numbers:** every figure comes from the run you film, so the text below has blanks (`$___`). Fill the captions in from the real run. Don't type numbers that aren't on screen.

## What's real and what isn't

| Part | Status |
|---|---|
| Setup in the welcome chat: pick apps → copy email → per-app card → "I've added it" → "KoreFi is verifying" | **Real** (`components/mvp3/Onboarding.tsx`). It's a fresh sign-up, not the Mon' Cafe account (see Before recording) |
| Chargeback recovery flow: every Thursday 8 AM → last week + last month → AI "What stands out" → dashboard → message | **Real** (template `chargeback-recovery` in `src/lib/moncafe/pieces.ts`) |
| Sending it to WhatsApp | **Real once you add the step.** The flow sends to Telegram today. Add a "Send to the manager on WhatsApp" step (the engine's `whatsapp/send_message`) |
| Asking questions on WhatsApp ("Which outlet had the most chargebacks?") | **Real (added 2026-12-11).** A message from the manager's WhatsApp that isn't a schedule or stock command goes to the KoreFi chat agent (`chatAgent`), which answers from the data tools. It remembers the last few turns, so follow-ups work |
| Changing what it sends by replying on WhatsApp ("From now on…") | **Real.** The chat agent drafts the change as a flow, switched off, and the WhatsApp reply says so |
| The same questions in the KoreFi web chat | **Real.** Same agent |
| WhatsApp as a choice in "How should we reach you?" at sign-up | **Not built.** The choices are Text, Email and Just here. Shot 4 skips it unless this is added |

## Shot list

| # | Time | On screen | Voiceover | Caption |
|---|---|---|---|---|
| 0 | 0:00–0:07 | Title card: "Mon' Cafe · 10 outlets · 3 delivery apps" | "Every week, the delivery apps take money back for missing items, wrong orders and cold food. Most owners never have time to check." | **Chargeback recovery** |
| | | **PART 1 · CONNECT ONCE** | | |
| 1 | 0:07–0:15 | **STEP 1.** KoreFi welcome chat: "Which delivery apps do you sell on?" Tap **DoorDash**, **Uber Eats**, **Grubhub** → Continue | "Setup happens once, in the chat. Pick the apps you sell on." | Pick your apps |
| 2 | 0:15–0:22 | The KoreFi email card. Tap **Copy** | "KoreFi gives you one email. It can only read reports. It never touches orders, menus or payouts." | Read-only. Nothing else. |
| 3 | 0:22–0:34 | ×4 speed: **Open DoorDash Merchant Portal** → Manage users → Add user → name "KoreFi Reports", paste the email, role Business Admin → Add user. Back in KoreFi: **I've added it** | "Add it as a user in each app. About a minute each." | About a minute per app |
| 4 | 0:34–0:40 | All three cards show **KoreFi is verifying** | "That's it. KoreFi's team checks it can see every store." | Done once. Never again. |
| | | **PART 2 · THE WEEK ON WHATSAPP** | | |
| 5 | 0:40–0:58 | **STEP 2 · Thursday, 8 AM.** Phone: the WhatsApp message arrives. Callouts on **Charged back**, **Won back** and **What stands out** | "Every Thursday, the week arrives where the owner already is. What was charged back, what KoreFi won back, and the one thing that stands out. No login, no report to read." | No login. No report. |
| 6 | 0:58–1:06 | Zoom on **Top outlet · Top dish · Top reason** | "It even says where the problem is: the outlet, the dish and the reason." | Where it keeps happening |
| | | **PART 3 · ASK, AND MAKE IT YOURS (still on WhatsApp)** | | |
| 7 | 1:06–1:20 | **STEP 3 · Just reply.** Phone: the owner types "Which outlet had the most chargebacks last week, and why?" The reply | "Want more? Just reply, in plain words. It answers from the same reports, with the numbers checked." | Ask in plain words |
| 8 | 1:20–1:36 | **STEP 4 · Make it yours.** Phone: "From now on, only send me the total and any outlet with more than 5 chargebacks." The reply: saved as a draft. Cut to KoreFi → Agents, the owner turns it on | "Too much detail? Say what you want instead. KoreFi changes the agent, and the owner checks it before it goes live." | Change it by replying |
| 9 | 1:36–1:52 | **STEP 5.** Open **Dashboards → Chargebacks**. The "Latest from Chargeback recovery" card, the chat beside it. Ask "How does this compare with last month?" | "And when they want the full picture, the dashboard has the same chat attached." | Same chat. Full detail. |
| 10 | 1:52–2:00 | Logo end card | "The apps take it back. KoreFi gets it back, and tells you on WhatsApp." | **KoreFi** · Chargeback recovery |

**If the video runs long:** cut shot 6 first (−8 s), then trim shot 9 to the dashboard only (−6 s). Keep part 1 short: it's sped up on purpose.

## Screen text, shot by shot

### Part 1 · Connect once (`components/mvp3/Onboarding.tsx`)

**Shot 1**
> First we need to see Mon' Cafe's reports. Which delivery apps do you sell on?

**Shot 2**
> Great. In each app, add this email as a user. It's a KoreFi inbox that can only read reports, never change orders, menus or payouts.

The email card: `moncafe-reports@korefiops.com` · **Copy**

**Shot 3 · the DoorDash card**
> **Open DoorDash Merchant Portal**
> 1. Choose **Manage users** in the left panel, then **Add user**
> 2. Name: **KoreFi Reports**, email: the one above
> 3. Role: **Business Admin**, or **Business Group Admin** with every brand ticked if you run several
>
> **I've added it** · I can't add users · Watch how (1 min)

After the tap:
> Thanks! We'll accept the invite at moncafe-reports@korefiops.com and check we can see every DoorDash store. Uber Eats and Grubhub next?

Film the portal step on a test merchant account only. Blur store names.

### Part 2 · The WhatsApp message (template `chargeback-recovery`, sent as WhatsApp)

> 🧾 *Chargeback recovery*
> _Week of ___ _
>
> 💸 Charged back: *$___* · __ orders
> ✅ Won back: *$___*
> ⏳ In dispute: *$___*
>
> 📍 Top outlet: ___
> 🍽 Top dish: ___
> ❓ Top reason: ___
>
> 📅 *Last month*
> 💸 $___ charged · ✅ $___ won back
> 📊 Usual week: $___
>
> 💡 *What stands out*
> ➖ (the AI's line 1: this week against a usual week)
> 📍 (the AI's line 2: one outlet, dish or app, only if it's notable)
>
> 👉 Full dashboard: KoreFi → Dashboards → Chargebacks

The "What stands out" lines are written fresh on each run. Read them before filming, and re-run if they're dull.

### Part 3 · Replies on WhatsApp (real AI answers)

**Shot 7** · on the phone, type: *"Which outlet had the most chargebacks last week, and why?"*
The answer names the outlet, the amount, and the main dish or reason, all from the data tools. Film whatever it says, and make sure it agrees with the WhatsApp message.

**Shot 8** · on the phone, type: *"From now on, only send me the total and any outlet with more than 5 chargebacks."*
The reply ends with "📝 Saved as a draft, switched off: *(flow name)*. Turn it on in KoreFi → Agents when it looks right." Cut to the agent page and show the owner turning it on. Say "the owner checks it before it goes live": that's what happens.

**Shot 9** · Dashboards → Chargebacks. The "Latest from Chargeback recovery" card shows the same summary the message sent. Ask in the chat beside it: *"How does this compare with last month?"*

## Before recording

- [ ] **Add the WhatsApp step:** open the Chargeback recovery agent → Workflow tab, and add "Send to the manager on WhatsApp" after the Telegram step (same text). Or ask the chat: "Also send the Chargeback recovery update to me on WhatsApp." Then check the step is published.
- [ ] **WhatsApp settings:** the `TWILIO_` settings in `.env.local`. From the phone you'll film, write **manager** to the KoreFi WhatsApp number so that phone gets the messages and its questions go to KoreFi.
- [ ] **24-hour window:** WhatsApp only lets KoreFi message a phone that wrote in the last 24 hours (unless a template is approved). Send any message from the phone shortly before pressing Run now.
- [ ] **Restart clears follow-ups:** the WhatsApp conversation memory is kept in the server's memory. Don't restart `npm run dev` between shots 7 and 8.
- [ ] **Run it now:** don't wait for Thursday. Press **Run now** on the agent page. Check the WhatsApp message arrives, and that "What stands out" reads well.
- [ ] **AI settings:** `AI_API_KEY` (and `AI_BASE_URL`, `AI_MODEL`) are needed for "What stands out" and for the chat answers.
- [ ] **Part 1 is a separate sign-up:** onboarding runs for a new sign-up only. Sign up fresh with the restaurant name "Mon' Cafe" so the email reads `moncafe-reports@…`. Film parts 2 and 3 on the real Mon' Cafe account (Log in).
- [ ] **Shot 8:** afterwards, switch the drafted flow off again (or delete it), so the real Thursday update isn't changed.
- [ ] **Window:** hide personal notifications, use a clean browser profile, and set the window to 1920×1080. Hide other WhatsApp chats.

## Edit notes

- Speed up part 1 (×4) and mark it with a "×4" tag, as in the other videos.
- Cut each chat wait down to about 1 s of the typing indicator.
- Keep captions on: many people watch with the sound off.
- **Don't say or show:** the owner approving or filing a dispute (KoreFi's team files every one), a connected bank, Telegram, or any competitor's setup screens.

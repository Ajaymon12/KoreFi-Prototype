# Inventory agent: demo video script

Length: about 2:02 (the setup shots 1a–1c add 20 s; the later shots are tightened to match the review doc). The voiceover is about 250 words, read at a calm 125–130 words a minute.
Format: the same style as the Schedule agent video. KoreFi orange backdrop, two phones side by side, a "STEP n" title on the left, white callout cards pointing at the key message, short shots of the agent page, and a KoreFi logo end card.

**Cast**
- **Left phone:** Nora, a barista on shift at Mon' Cafe Hyde Park. She does the count in her Telegram bot chat.
- **Right phone:** Elena, the manager. She approves the order.

**Message text:** every bot message below is copied from the templates in `src/lib/moncafe/server/inventory.ts`. Quantities, prices and dates are illustrative: the real run will produce its own. Use whatever the run gives you, and update the captions to match.

## Shot list

| # | Time | On screen | Voiceover | Caption |
|---|---|---|---|---|
| 0 | 0:00–0:06 | Title card: "Morning stock count · 7 items · 4 suppliers" | "Every morning someone counts the milk, the beans and the pastries, then someone else works out what to order." | **Inventory agent** |
| 1a | 0:06–0:14 | **Start 1.** Agents page → click the Inventory agent card ("Daily, 7:00 AM") → `/agent?id=auto-ordering` | "Our Inventory agent does both, and it takes a minute to start. Open Agents and pick the Inventory agent." | Agents → Inventory agent |
| 1b | 0:14–0:26 | **Start 2.** `/settings`: the Stock items and Suppliers notes | "Tell it what you count and who you buy from, in plain words: whole milk, keep ten gallons, order by 2 PM." | Set up in plain English |
| 1c | 0:26–0:38 | **Start 3.** **Publish** → "Approve before it goes live" dialog → **Approve and publish** → the "Runs on its own" switch turns on | "Publish, check who it will message, and approve. Now it runs every morning at seven. Run now starts it straight away." | You approve who it messages |
| 2 | 0:18–0:26 | **STEP 1 · Count time.** Left phone: the count ask arrives | "Nora gets one message. No form, no app to learn." | One nudge. Voice or text. |
| 3 | 0:26–0:40 | **STEP 2.** Nora sends a voice note. The reply shows what was heard, what was counted and what's missing | "She just says the count out loud. It hears the voice note, knows each unit, and asks only for what's missing." | Asks only for what's missing |
| 4 | 0:40–0:50 | **STEP 3.** The second voice note includes "avocados 400". The reply flags it | "Four hundred avocados? It checks before it saves." | Odd numbers checked |
| 5 | 0:50–1:00 | **STEP 4.** Nora corrects it, the count is complete. Cut to the Stock & orders dashboard filling in | "She corrects it, and the count goes straight to Elena." | Count done in under a minute |
| 6 | 1:00–1:16 | **STEP 5 · The order check.** Right phone: Elena gets the plan | "Elena gets one plan, built from the last four weeks of sales for the same days. It knows the beans come twice a week, so it says what can't arrive in time." | Built from 4 weeks of sales |
| 7 | 1:16–1:30 | **STEP 6 · What if?** Elena taps **What if Fri's big order is confirmed?** | "Northwind might book a forty-latte breakfast on Friday. One tap shows what would change, and only that." | Only the difference |
| 8 | 1:30–1:40 | **STEP 7.** Elena taps **Include the big order**, then **Looks good**. The recap by supplier appears | "She includes it. The recap goes by supplier: when each order arrives, and what it costs." | By supplier, with prices |
| 9 | 1:40–1:52 | **STEP 8.** Elena taps **Confirm and email suppliers**. Cut to the email in the inbox, then the Week ahead sheet | "One more tap, and every supplier gets their order by email." | One tap. Four suppliers. Nothing typed. |
| 10 | 1:56–2:02 | Logo end card | "Your team counts. KoreFi orders." | **KoreFi** · Inventory agent |

**If the video runs long:** cut shot 4 (the odd-number check) first. The setup shots 1a–1c stay in.

**Review copy:** the manager-facing version, with the final timings and voiceover, is the Claude Doc "Inventory agent demo video: script for review". Where the two differ, the doc wins.

## Bot messages, shot by shot

### Shot 2 · Count ask (left phone)
> ☀️ **Count time · Hyde Park**
> @Nora, send the stock count by voice or text.
>
> Whole milk (gallons) · Oat milk (cartons) · Espresso beans (bags) · Matcha (tins) · Butter croissants · Almond croissants · Avocados
>
> Example: “whole milk 6, oat milk 4”.

### Shot 3 · Voice note 1
Nora says: *"Whole milk 5, oat milk 4, espresso beans 1."*
> 🎙 “Whole milk 5, oat milk 4, espresso beans 1.”
>
> ✅ @Nora, got 3 of 7 for Hyde Park
> • Whole milk 5 gallons
> • Oat milk 4 cartons
> • Espresso beans 1 bag
>
> ❓ Matcha – how many tins?
> ❓ Butter croissants – how many butter croissants?
> ❓ Almond croissants – how many almond croissants?
> ❓ Avocados – how many avocados?

### Shot 4 · Voice note 2 (with the odd number)
Nora says: *"Matcha 2, butter croissants 10, almond croissants 4, avocados 400."*
> ⚠️ Avocados 400? Usually up to 60. Send the right number, or say “keep avocados 400”.

The callout points at this line. The other four items show as counted, 6 of 7.

### Shot 5 · Fix
Nora says: *"Avocados 4."*
> ✅ @Nora, all 7 counted for Hyde Park. Sent to your manager.

### Shot 6 · The order check (right phone)
> 📦 **Order check · Hyde Park · Thu, Dec 17**
> Next 7 days: 2,340 drinks and food forecast (same days, last 4 weeks)
> ⏳ Office breakfast for Northwind (40 lattes, 30 butter croissants, 20 almond croissants) isn't confirmed yet, so it's not in this order
>
> 🔴 **Order today**
> • Whole milk – 3 cases (short tomorrow)
> • Oat milk – 1 case (short tomorrow)
> • Butter croissants – 3 cases (short tomorrow)
> • Almond croissants – 2 cases (short tomorrow)
> • Avocados – 1 case (short tomorrow)
>
> ⚠️ **Too late to order**
> • Espresso beans – runs out Sat, 2-day delivery. Buy 1 bag locally. 2 bags arrive Sat.
>
> 💵 $373 · 4 suppliers

Buttons: **👍 Looks good** · **🤔 What if Fri's big order is confirmed?** · **Skip today**

### Shot 7 · What if
> 🤔 **If Office breakfast for Northwind is confirmed**
>
> 🔼 **What changes**
> • Whole milk – 3 → 4 cases (+$18)
> • Butter croissants – 3 → 5 cases (+$52)
> • Almond croissants – 2 → 4 cases (+$38)
> Everything else stays the same.
>
> …the same plan as above…
> 💵 $481 · 4 suppliers

Buttons: **Keep current plan** · **Include the big order**

### Shot 8 · Recap
> 👍 **Ready to confirm · With the big order**
> Hyde Park
>
> 🚚 **Milk and dairy** · arrives Fri · $93 · order by 2 PM
>    Whole milk 4 cases · Oat milk 1 case
>
> 🚚 **Bakery** · arrives Fri · $206 · order by 1 PM
>    Butter croissants 5 cases · Almond croissants 4 cases
>
> 🚚 **Produce** · arrives Fri · $58 · order by 3 PM
>    Avocados 1 case
>
> 🚚 **Coffee beans** · arrives Sat · $124 · order by 12 PM
>    Espresso beans 2 bags
>
> 💵 Total $481 · 4 suppliers

### Shot 9 · Confirmed
> ✅ **Order confirmed · With the big order · $481**
> Hyde Park
> ✉️ Suppliers emailed. Please check each order when it arrives.
> *Demo: the emails went to the test inbox, not to the suppliers.*

The email (show the Bakery one):
> **Subject:** Order for Mon' Cafe Hyde Park, delivery Fri
>
> Hi Bakery team,
>
> Please deliver to Mon' Cafe Hyde Park on Fri:
> - 5 cases Butter croissants
> - 4 cases Almond croissants
>
> Thank you,
> Mon' Cafe Hyde Park

**Before you film the email:** crop out the "(KoreFi demo: this order went to a test inbox…)" line at the bottom, or leave it in and say so in a caption. Do the same for the italic demo line in the Telegram message. Don't let it look as if real suppliers were emailed.

## Before recording

- [x] **Emails:** `RESEND_API_KEY` and `MONCAFE_ORDER_EMAIL_TO` are set. Send one test run and check the email arrives in the inbox you'll film.
- [x] **Sheet:** `MONCAFE_SHEETS_WEBHOOK` and `MONCAFE_SHEETS_TOKEN` are set. The agent now fills three tabs: Week ahead (step 5), and Daily count + Orders by supplier (step 14). Check all three fill on a test run.
- [ ] **Film on a Friday:** the big order (Northwind) is now on **Saturday**, and the what-if only changes the order the day before. Filming on another day means moving the Big orders line to tomorrow.
- [ ] **Beans:** coffee beans are now ordered Monday and delivered Wednesday. On a Friday they show as "Too late to order: buy locally", so the order goes to 3 suppliers (Milk and dairy, Bakery, Produce).
- [ ] **Stock list setup (new step 2 of the workflow):** it only asks Elena when Settings → Stock items is EMPTY. Copy the current Stock items note somewhere safe, then clear it before filming. Leave Suppliers as it is: it keeps the beans on Mondays/Wednesdays rule.
- [ ] **Order sheet photo:** prepare a clear photo (or a printed sheet) listing the 7 items with unit, case size, supplier and price, as in the Stock items note. If a price is missing, the bot asks for it under "Still need", which slows the shot.
- [ ] **Setup goes to Elena's chat** (the outlet's manager chat). The count starts right after she taps "Looks right, save it".
- [ ] **Turn it on in the video:** the agent is published but "Runs on its own" is off right now. That's what shot 3 needs, so leave it off until you film.
- [ ] **Hands-on mode:** in Nora's bot chat, press **Start** once, so the bot doesn't answer from its script.
- [ ] **Starting a count:** don't wait for 7 AM. Press **Run now** on the agent page, or write "stock count" to the bot.
- [ ] **Voice notes:** rehearse the three voice notes once. 400 avocados is above the shelf limit (60), so the check fires.
- [ ] **Window:** hide personal notifications, use a clean browser profile, and set the window to 1920×1080.

**Messages:** the shot-by-shot message text and example numbers are kept up to date in the review doc. Where this file differs, the doc wins.

## Edit notes

- Each reply takes a few seconds to arrive. Cut each wait down to about 1 s of the typing indicator.
- Mark every speed-up with a small "×10" or "later" tag, as in the Schedule video.
- Keep captions on: many people watch with the sound off.
- **Don't say or show:** price comparison between suppliers, POS-based usage, or edits to the sheet being read back. None of these are built. The forecast comes from sample sales data.

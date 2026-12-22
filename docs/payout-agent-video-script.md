# Payout agent: video script (draft 2)

> Video v1 (98 s) follows this script with small wording changes; its exact voice-over is `lines.mjs` in the video project. It adds what you keep per app (DoorDash 70¢, Uber Eats 69¢, Grubhub 76¢).

**Length:** about 1:45 · **Style:** same as the Chargeback agent video · **Voice:** Kokoro af_heart

Every number is what the Mon' Cafe Payout reconciliation agent produces for the week of Nov 30–Dec 6.

| Time | On screen | Voice-over / caption |
|---|---|---|
| 0:00 | Three app cards add up: "This week's delivery sales $108,291" | Your delivery apps say you sold a hundred and eight thousand dollars. |
| 0:04 | Bank card slides in: "Deposited $76,761". The gap pulses: "−$31,530" | Your bank got seventy-seven. |
| 0:08 | App logos, a POS logo, a pile of report files | Finding out why means three apps, your POS, and hours of spreadsheets. |
| 0:12 | Card: "Probably fees?" | So most weeks, nobody checks. |
| 0:15 | **Title:** KoreFi Payout agent | The KoreFi Payout agent does. |
| 0:20 | **STEP 1 · Connect once.** Delivery apps tick, then the POS, then the bank: "Read-only access" | Connect your apps, your POS and your bank once. Read-only. |
| 0:28 | **STEP 2 · Checks every order.** Rows pair up, "Delivery apps" and "Your POS". Counter runs to 3,895 | Each week, it matches every delivery order to your POS. |
| 0:35 | "3,884 check out · 11 to look at" | Three thousand, eight hundred and eighty-four check out. Eleven need a look. |
| 0:40 | **STEP 3 · A WhatsApp every Thursday.** Phone with the message | Every Thursday at eight, you get one message. |
| 0:47 | **STEP 4 · Every dollar explained.** Sales $108,291 → Commission −$26,398 → Your promotions −$3,267 → Ads −$1,468 → Error charges −$397 → Paid $76,761 | Here's where the rest went: commission, your own promotions, ads, and error charges. |
| 0:55 | "71¢ of every dollar" | You keep seventy-one cents of every dollar. |
| 0:59 | **STEP 5 · Catches what slips through.** "Damen · DoorDash · $18.50 · Cancelled in 4 seconds. Your kitchen made it." | DoorDash cancelled this order in four seconds. Your kitchen still made it. |
| 1:06 | "Oak Park · DoorDash · $32.40 · Cancelled: store closed · Sun 7:10 PM". Callout: "DoorDash says open until 8. You close at 7." | This one came in after closing, because the app still showed you open. |
| 1:13 | "Gurnee · Sat 3:11 to 6:53 PM · 9 of 75 orders not in your POS". Callout: "One problem: the tablet was offline" | And on Saturday, one store's tablet dropped offline. Nine orders, one problem. |
| 1:20 | "4 orders cancelled after you made them. The app still paid. Nothing to do." | It knows what isn't a problem, too. |
| 1:25 | **STEP 6 · Just ask.** Same WhatsApp chat, the owner types: "Why is Toast $61 lower than DoorDash at Hyde Park?" | Ask it anything about the week. |
| 1:32 | The reply, then the file arrives in the chat: "11 orders to check.xlsx" | It answers from your own reports, and sends the list. |
| 1:37 | Ticks: Every order checked · Every dollar explained · Problems caught | |
| 1:41 | **End card:** KoreFi Payout agent | Every order checked. Every dollar explained. |

## The Thursday message (0:40)

> 🧾 **Payout check** · Week of Nov 30–Dec 6
> ✅ 3,884 of 3,895 delivery orders check out
> 💵 Sales $108,291 → the apps paid $76,761
> You kept 71¢ of every dollar
>
> 👀 3 things to look at
> • Damen: app cancelled it, your kitchen made it ($18.50)
> • Oak Park: cancelled as “store closed” ($32.40)
> • Gurnee: tablet offline Sat 3:11 PM to 6:53 PM (9 orders)
>
> Reply here to ask about the week

## The follow-up (1:25)

> **Owner:** Why is Toast $61 lower than DoorDash at Hyde Park?
>
> **KoreFi:** 4 customers cancelled pickup orders after your kitchen made them. DoorDash still paid you for them. Toast marks them as voided, so it shows $61 less. Nothing to fix.

## Changed from draft 1

- The week is Nov 30–Dec 6, the same as the Chargeback agent video, so the $397 is the same $397 in both.
- All totals are Mon' Cafe's. The $397, $18.50, $32.40 and $61 stayed.
- The bank is now connected in Step 1 too, so the opening "Your bank got" line holds.
- "3 need a look" is now 11 orders, 3 things: the offline tablet alone is 9 orders.
- "Store closed" moved to 7:10 PM, because Mon' Cafe closes at 7.
- The $61 question names Hyde Park: across all outlets, the offline tablet changes the gap too.

## Shown in the video, not built yet (as of 17 Dec 2026)

- **Bank connection:** read-only, through a bank-data API such as Plaid. Today the agent compares the apps with the POS only.
- **Asking in WhatsApp:** today the follow-up works in the KoreFi chat.
- **The Excel sent in WhatsApp:** today it's a download link in the KoreFi chat.
- **The message's last line:** the agent's real message says "Ask about the week in KoreFi" until WhatsApp replies work.
- **Live app and POS connections:** today both sides are sample data.

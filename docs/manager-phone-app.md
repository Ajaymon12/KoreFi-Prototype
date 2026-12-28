# The manager's phone app

Where: `/mobile`, for a manager on a phone. From the staff's practice day: Practice, then Manager view.
Code: `components/moncafe/mobile/ManagerApp.tsx` (screens), `lib/moncafe/managerPractice.ts` (rules), `scripts/moncafe-manager-practice-test.ts` (test).
The real schedule: `ManagerShifts.tsx` (screens), `lib/moncafe/managerShifts.ts` and `server/managerShifts.ts` (what they see and do), `scripts/moncafe-manager-shifts-test.ts`. Chats: `lib/moncafe/managerChat.ts`, `api/moncafe/manager/ask`, `scripts/moncafe-manager-chat-test.ts`.
The tab bar, chat, Ask button, headings and lists are the staff app's (`StaffTabs.tsx`, `StaffChat.tsx`). Change them there, so both stay the same. Design: Figma "Staff" page, 865:18815 and 809:7768.

## The idea

KoreFi does the work and brings the manager only what needs a decision. Today shows one thing at a time, the most urgent first.

| Tab | What it's for |
|---|---|
| Today | What needs them now, what else is waiting, each outlet's last count, what's low everywhere, what they've done |
| Shifts | This week and next by outlet, requests, replies, shifts with nobody, someone late |
| Stock | The counts staff shared, and the order that keeps them above the minimum |
| Chats | Shifts and Stock: KoreFi says what's new, and answers questions by text or voice |

Ask (beside the tabs) sends a question to the right chat. You (the round button) has their team, alerts, practice, the full workspace and sign out.

## Flows, the most urgent first

1. **Someone is late.** KoreFi messages, calls, then asks the team. If nobody can cover: ask another outlet, run one short, or sort it themselves.
2. **A count comes in.** See what's low, check the order, change amounts, approve.
3. **A delivery is short.** See what's missing, send the email to the supplier or sort it themselves.
4. **Requests.** Approve or decline a swap or a day off.
5. **Someone hasn't answered** about next week: find cover, or call them.
6. **Next week is ready.** Check each outlet by day, fill the open shift, invite staff.

## What's real and what's practice

| | Now | Needed to make it real |
|---|---|---|
| Stock, who counted, notes, what's low | Real, from shared counts | |
| Their team | Real. Staff are under every manager who has one of their outlets, as picked in Settings, Users and access | |
| Order amounts | Use a day × days until the delivery + the minimum, less what is here and already on its way, in full cases (`suggest` in managerPractice.ts). So an item can be on the order before it is low | The real delivery days (My restaurant, Vendors; 2 days until saved), and each outlet's own use a day: now Tennessee's rough average, in stockList.ts |
| Approving an order | Practice, nothing is sent | The supplier's email address, and the manager's yes to send |
| Shifts, late staff, cover, invites, replies | Real, from the Schedule agent, only their outlets. Read again every 30 seconds while the app is open | A planned week. To message staff: Telegram connected, with a manager chat and the staff group |
| The Shifts chat | Real: every message is answered by the AI, also before there is a schedule. Who the staff and managers are comes from Users and access. Asked to run the Schedule agent, it shows a Build next week button (`server/scheduleRun.ts`, `scripts/moncafe-schedule-ask-test.ts`). A week that is already built is never built again from the chat | The Staff sheet connected in Integrations |
| Requests | Real, when staff ask the Schedule agent on Telegram | Requests from the staff phone app, which is still a practice day |
| Short delivery | Practice | Delivery checks saved on the server |
| Alert when staff share a count | Real, also while the app is closed. For managers who are signed in and turned alerts on. On an iPhone, KoreFi must be on the home screen | |
| Alerts for everything else | Not built | The real events above |

A manager who is signed in sees no made-up shifts until they pick something in Practice.
In Practice a strip says so, with Stop to go back. Practice has its own chats, so a real button is never in them.
Every tap that messages staff says who gets a message. Chats and practice decisions are kept on that phone, for that day.

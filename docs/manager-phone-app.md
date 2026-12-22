# The manager's phone app

Where: `/mobile`, for a manager on a phone. From the staff's practice day: Practice, then Manager view.
Code: `components/moncafe/mobile/ManagerApp.tsx` (screens), `lib/moncafe/managerPractice.ts` (rules), `scripts/moncafe-manager-practice-test.ts` (test). Design: Figma "Staff" page, 865:18815 and 809:7768.

## The idea

KoreFi does the work and brings the manager only what needs a decision. Today shows one thing at a time, the most urgent first.

| Tab | What it's for |
|---|---|
| Today | What needs them now, what else is waiting, each outlet's last count, what's low everywhere, what they've done |
| Shifts | Next week by outlet, requests, replies, someone late |
| Stock | The counts staff shared, and the order for what's low |
| You | Their team by outlet, install, practice, full workspace, sign out |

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
| Order amounts | Worked out from the real count | A shelf amount for each item: now it only gets back to the minimum |
| Approving an order | Practice, nothing is sent | The supplier's email address, and the manager's yes to send |
| Shifts, late staff, cover, replies | Practice | Connect the Schedule agent |
| Requests | Practice | Staff's requests saved on the server |
| Short delivery | Practice | Delivery checks saved on the server |
| Alert when staff share a count | Real, also while the app is closed. For managers who are signed in and turned alerts on. On an iPhone, KoreFi must be on the home screen | |
| Alerts for everything else | Not built | The real events above |

A manager who is signed in sees no made-up shifts until they pick something in Practice.
What they decide is kept on that phone, for that day.

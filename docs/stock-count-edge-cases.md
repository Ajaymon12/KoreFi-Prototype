# Counting stock by voice: what really happens in a kitchen

What the count call has to cope with, and what it does. The tests are in `scripts/moncafe-count-call-test.ts`.
Rules that hold throughout: staff say the list in any order, KoreFi never goes item by item, and no number is saved or dropped silently when it's unclear.

| What happens | What staff say | What KoreFi does |
|---|---|---|
| The same item is in two places | "tofu 3 in the walk-in", "tofu 2 on the line" | Adds them: "Tofu, 5 units in all." |
| More turns up | "two more tofu", "another case of tofu" | Adds it and says the total |
| The same item again, no place | "tofu 2" when it's already 3 | "Add 2, or change it to 2?" |
| Open bags | "a bag and a half", "seven tenths", "a third" | Saves the part |
| Vague amounts | "almost empty" | "About how much? A quarter, or a half?" |
| A range | "4 or 5" | Asks which |
| Sums, rows, cases, counting aloud | "4 plus 3", "3 rows of 4", "4 cases plus 7", "one two three" | Works it out |
| Weights and other pack sizes | "300 g", "2 jars of 8 ounces" | Turns them into the item's own unit |
| Changes | "scratch that", "take off the cilantro", "that was thigh" | Undoes, removes or moves it, and says so |
| Out of stock | "86 the pork", "no basil" | Zero, which is different from not counted |
| Gone bad | "3 bags but one is bad" | Counts the good ones |
| Marinated chicken | "2 bags marinating" | Leaves it out: it's counted later |
| Talk with coworkers | "order 5 more tofu", "table 12 needs two waters" | Ignores it |
| Misheard names | "toe food", "tie basil" | Reads them as tofu and thai basil |
| Very different from last time | "tofu 36" after 6 last time | Saves it if it's within the item's limit; the manager's summary lists big changes |
| Spanish or Thai | "tofu siete" | Understands and answers in that language |
| No signal in the walk-in | Anything | The phone records it and sends it when there's signal |
| The phone locks | Nothing | The call pauses and carries on when they're back. After 10 minutes it ends, and the count is kept |

## Known limits

- Speech waiting for signal is lost if the app is closed first, and the page needs signal to open.
- Two people counting at once make two separate counts.
- Spanish and Thai use fixed word lists that no native speaker has checked yet.

## Converting, stopping, and one set of numbers (22 December 2026)

- **Units:** kilos, grams, pounds, ounces, bags, units, bundles and cases convert both ways. Vegetable oil also converts from gallons, liters, quarts and cups. Its 560 oz is read as 35 lb of oil (a weight), using 0.92 kg a liter.
- **Bags, jars and packs** of something counted in units are one unit each. A pack is never a case.
- **Asked, not counted:** "how many units is 600 g of garlic?" gets the answer and "Want me to put that down?". Only a yes writes it.
- **Cut by a pause:** "three hundred" … "grams" is read again as one amount.
- **Stop** ends the call at once and keeps the count. "Stop talking" only makes KoreFi quiet. "That's all" still names what's missing.
- **OpenAI Live's own words** are checked against the count: an item with no number gets it, and a different number is asked about.
- **Limit:** the free voice can't hear "stop" while it is speaking.

## Zones, taking away, limits, low stock, notes and "not today" (22 December 2026)

| What happens | What staff say | What KoreFi does |
|---|---|---|
| Zones | "main 2, fried shallot 8" | The list is grouped by zone (Main 1, Main 2, Freezer, Refrigerator), with a tick when one is finished. Any order works |
| Pack sizes | "5 fried shallot" | It comes in 1,000 g and 300 g packs, so KoreFi asks "Which pack size?" and writes nothing down until they say. "2 big and 5 small" is 3,500 g and isn't asked about. Shown in grams. Only fried shallot so far ("also in 300 g" in the stock list) |
| A zone is done | "main 2 is done" | Names only what's missing there. Quiet if nothing is |
| A zone is empty | "nothing in the freezer" | "Put zero for ground pork?" Only a yes saves it |
| Taking away | "4 cases minus 8", "2 cases, 3 short", "=12*3-2" | Works it out |
| Not a number to save | "2 less than yesterday", "minus 2 tofu" with no count yet | Asks how many |
| Far too many | "thai basil fifteen" | Checks it. Each item's limit is a little above the most the kitchen has written down |
| Low stock | "what's low?" | Lists what is under its minimum. Also shown once at the end |
| Something is needed | "we need cornstarch", "tell the manager the scale is broken" | Saves a note in their own words |
| Not on the list, and gone | "out of oyster sauce" | Says it isn't on the list, and notes it |
| Not here today | "cilantro NA", or the Not today button | Not zero, and not missing |

- The limits and minimums are in `src/lib/moncafe/stockList.ts` ("low under", "check over"). They don't change ordering. The minimums are one outlet's; each outlet needs its own.
- Waiting for the kitchen's answers: packaging boxes, trays and tubs, and the marinated chicken count.

## Sharing the count with the manager

- When everything has a number (or staff finish without the rest), the chat shows the count as a card: items by zone with pictures, low marks, "Not today" and notes. Tapping a number changes it.
- KoreFi asks "can I share it with Marcus?". Nothing is shared without a yes. "Not yet" keeps the count as it is.
- Sharing updates the outlet's stock (`server/stock.ts`, `/api/moncafe/stock`). Items left out of a count keep the number and date they had. Sharing the same count again corrects it.
- The manager view (`mobile/stockParts.tsx`) checks for a new count every 8 seconds. Signed-in staff can't open it.
- Not connected: the Inventory agent's orders and the desktop Stock & orders dashboard. The manager isn't messaged.

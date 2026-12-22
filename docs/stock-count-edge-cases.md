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
| Very different from last time | More than 3 times the last count, and at least 5 more | Checks the number; the manager's summary lists big changes |
| Spanish or Thai | "tofu siete" | Understands and answers in that language |
| No signal in the walk-in | Anything | The phone records it and sends it when there's signal |
| The phone locks | Nothing | The call pauses and carries on when they're back. After 10 minutes it ends, and the count is kept |

## Known limits

- Speech waiting for signal is lost if the app is closed first, and the page needs signal to open.
- "More than usual" uses guessed limits until there are real ones for each item.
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

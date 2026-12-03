# Activepieces template format (reverse-engineered)

Reference for building KoreFi's agent workflows the way Activepieces builds flows.

- **Source page:** https://cloud.activepieces.com/templates/2X9cnRbvzxOkxjrwqSNDN ("Create Investor Update Deck")
- **Data:** `GET https://cloud.activepieces.com/api/v1/templates/<id>`. It's public JSON, and official templates need no sign-in.
- **Stored copy:** `src/lib/activepieces/templates/investor-update-deck.json` (fetched 2026-12-02)
- **Types + reader:** `src/lib/activepieces/template.ts` (`ApTemplate`, `flattenFlow`)

## Shape

```
Template
├─ name, summary, description, author, categories[], tags[] (chips: "$4,500/year", "2 hours")
├─ blogUrl            → the "Setup guide" button
├─ pieces[]           → the "Used Pieces" grid
└─ flows[]            → "What's included?" (one flow here)
   └─ trigger         (name "trigger", type PIECE_TRIGGER)
      └─ nextAction   (step_1) → nextAction (step_2) → … → step_7
```

Steps form a **linked list**, not an array. Each node nests the next one in `nextAction`. The page's canvas
numbers them 1…N, with the trigger as 1, and draws "End" after the last.

Each node's `settings`:

| Field | Meaning |
|---|---|
| `pieceName` / `pieceVersion` | Integration package and semver range (`@activepieces/piece-stripe`, `~0.6.4`) |
| `triggerName` / `actionName` | Operation within the piece (`every_month`, `search_subscriptions`) |
| `input` | The configured values |
| `propertySettings` | Per-field mode. Every field is `MANUAL` here. Custom API calls also carry a field `schema`. |
| `errorHandlingOptions` | `retryOnFailure`, `continueOnFailure` (all false here) |

## Expressions inside `input`

- `{{connections['<id>']}}` is the account the step signs in with. Ids belong to the template author, so
  "Use Template" asks the user to connect their own.
- `{{step_5['database']['id']}}` reads an earlier step's output. This is how data flows between steps.
- The AI step (7) builds its prompt by pasting earlier outputs into a text template:
  `Stripe : Churn : {{step_2['count']}} … hubspot find deals : {{step_4}}`.

## The investor-update flow

| # | Name | Piece · operation | Key input | Reads from |
|---|---|---|---|---|
| 1 | Every Month | schedule · every_month | day 1, hour 0 | n/a |
| 2 | Subscriptions status = active | stripe · search_subscriptions | status active, limit 100 | n/a |
| 3 | Search Subscriptions Churn | stripe · search_subscriptions | status canceled | n/a |
| 4 | Get Monthly_Update | google-sheets · get-many-rows | a fixed spreadsheet | n/a |
| 5 | Find Deal | hubspot · find-deal | dealstage closedwon / closedlost | n/a |
| 6 | Retrieve Database Structure | notion · retrieve_database | a fixed database id | n/a |
| 7 | Custom API Call | notion · custom_api_call | POST `/v1/databases/{id}/query` | step 5 |
| 8 | Generate Presentations (async) | presentation (Presenton) · generate_presentations | 8 slides, pptx, prompt + instructions | steps 1–4, 6 |

Pattern: **schedule → gather from N sources → one AI step that writes the output.** The AI step has two
text fields. `content` holds the data, built from step references. `instructions` holds the brief: role,
tone, required sections, and "avoid fluff".

The description promises "exports it as a PDF, emails investors, and archives the report", but the flow ends
at the deck (exported as pptx). There is no email or archive step.

## Mapping to KoreFi (`src/lib/mvp3/workflows.ts`)

| Activepieces | KoreFi `Workflow` |
|---|---|
| `name`, `description` | `title`, `overview` |
| trigger (schedule) | `triggers[]` (e.g. "Monthly, 1st at 8:00 AM") |
| `pieces[]` / connections | `integrations[]` (DoorDash, Uber Eats, Toast…) |
| actions | `groups[].steps[]` (we group steps under plain-English headings; AP keeps a flat list) |
| AI step `instructions` | `payoutSettings.instructions` sections (Purpose, rules) |
| output (pptx) | `deliver` (email / dashboard) |
| `tags` savings chips | nothing yet, but a "Saves ~2 hours/month" chip could sit on agent cards |

# KoreFi Agents: design language ("Glass")

Source: Figma **Korefi – Agents**, Section 2 (node `613:6561`)
<https://www.figma.com/design/lLKhXbiNfFTu8fncJYaycH/Korefi---Agents?node-id=613-6561>

The section has 11 desktop frames, each 1440 × 900:

| Frame | Node | What it shows |
|---|---|---|
| Sign in / KoreFi family | `613:6636` | Split screen: sign-in form + "AI agents that run your restaurant's back office" with the three teams |
| A2 / Agent page, Overview | `613:7481` | Agent header, next/last run figures, How it works, Dashboard, Latest runs |
| A2 / Agent page, Workflow | `613:7627` | Node canvas with the last-run banner |
| A2 / Agent page, Workflow, step open | `613:7836` | Canvas + step inspector on the right |
| A2 / Agent page, Runs | `613:8093` | Runs table with an expanded failed run |
| Welcome / 1 Website and files (+ new) | `613:8252`, `613:8716` | Onboarding: website + file drop |
| Welcome chat / 1–4 | `613:9023` → `613:9304` | Reading, Messages (Telegram/Sendblue), Check the details, All set |

---

## 1. The idea in one line

**Warm, quiet paper with a little glass on top.** Nearly everything sits on white or warm off-white. Depth comes from very soft warm shadows, faint top-to-bottom gradients and inner "lip" highlights, never from heavy colour. Orange is used rarely. It marks where you are (tab underline, step "now"), what you can click (links), and the single most important action on onboarding screens. The agent mascots carry the personality, so the UI around them stays calm.

The Figma variables are grouped as **Glass/…**, which is where the name comes from.

---

## 2. Colour

### Surfaces (warm neutrals)

| Token | Value | Use |
|---|---|---|
| `--color-background-primary` | `#FFFFFF` | Main content area, chips |
| `--color-background-secondary` | `#FFFFFF` | Logo circles, inputs |
| `Glass/Panel` | `#FCFBF9` | Raised panels |
| `Glass/Page` | `#F7F5F3` | Page / sidebar tint, sign-in hero panel |
| `Glass/Selected` | `#00000012` (≈7% black) | Active nav item, selected theme toggle |
| Card gradient | `#FFFFFF → #FDFCFB` (top-left → bottom-right) | Every content card |
| Hero card gradient | `#FFFFFF → #FFFBF9` | The "Next run / Last run" figures card (slightly warmer) |
| Button / pill gradient | `#FFFFFF → #F8F4F1E6` (vertical) | Secondary buttons, account pills, unselected options |
| User bubble gradient | `#F3EFEC → #EAE5E1` (vertical) | "You said" chat bubbles |

### Borders

| Token | Value | Use |
|---|---|---|
| `Glass/Border` | `#E9E5E2` | Dividers inside cards, pills, column rules |
| Card border (raw) | `#E6E1DC` | Outer border of glass cards |
| `--color-border-default` | `#E2E2E2` | Chips, inputs, table rules, action-bar top rule |
| `--color-border-darker` | `#C7C7C7` | Timeline connector line |

### Text

| Token | Value | Use |
|---|---|---|
| `Glass/Title` | `#1F1C1A` | Page titles and big figures (warm near-black) |
| `--color-text-primary` | `#171717` | Body, labels, values |
| `--color-text-secondary` | `#6F6F6F` | Meta, helper text, inactive tabs and nav |
| `--color-text-clickable` | `#BD4B00` | Text links (Edit, Open, All runs, Show on the workflow) |
| `--color-text-danger` | `#CD2B31` | Stopped / failed |
| `--color-text-success` | `#18794E` | Worked (status dot, check icons) |
| `--color-text-inverse-primary` / `Glass/On primary` | `#FFFFFF` | Text on dark buttons |
| `--color-text-inverse-secondary` | `#F3F3F3` | Text on orange buttons |

### Brand and state

| Token | Value | Use |
|---|---|---|
| `--color-primary` | `#F76808` | Tab underline, restaurant logo tile, orange button mid-stop |
| `--color-primary-solid` / `--color-focus-primary` | `#BD4B00` | Orange button bottom-stop, selected-option border, focus |
| Orange button top-stop | `#FFB381` | |
| Selected option fill | `#FEF8F4 → #FFCCA7` (vertical) | Chosen card in a choice group (e.g. Telegram) |
| `--color-danger-lightest` | `#FFF8F8` | Error callout background |
| Glass/Primary | `#1F1C1A` | Dark button base |

**Rule of thumb:** a screen should have at most one orange fill. Most screens have none and use the dark button.

---

## 3. Typography

One family: **Google Sans Flex** (Regular 400, Medium 500), with `lnum` and `tnum` turned on so numbers line up. There is no bold. Emphasis comes from Medium weight or from the darker title colour.

| Style | Size / line height | Tracking | Use |
|---|---|---|---|
| Jumbo/Medium | 36 / 1.0 | −3% (−1.08px) | Big figures: "Thu 8:00 AM", "Stopped" |
| Page Title/Medium | 26 / 1.2 | −2% (−0.52px) | Agent description, welcome heading, "The last run stopped" |
| Subtitle/Large | 18 / 1.2 | −1% (−0.18px) | Card titles: "How it works", "Latest runs" |
| Body/Large | 16 / 1.5 | 0 | Tabs, dashboard summary sentence, website field |
| Body/Medium | 14 / 1.5 | 0 | Default text, nav, table cells, chat |
| Body Bold/Medium | 14 / 1.5, Medium | 0 | Step names, row labels, active nav, breadcrumb current page |
| Button Text/Medium | 14 / 1.2 | 0 | All buttons |
| Body/Small | 12 / 1.3 | +2% (+0.24px) | Labels above fields, node meta, helper lines, sidebar "Workspace" label |

Titles are Regular, not Medium. The large type is light and tightly tracked, and the small type is slightly open.

> Note: the tab labels in the Figma file are set in *Hanken Grotesk* 16/1.45. This looks like a leftover. Use Google Sans Flex Body/Large instead.

---

## 4. Spacing, radius and size

**Spacing scale (px):** 0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 52.

- Card padding: 24 on the sides, 20 on top and 24 at the bottom. The card title row has 12 below it, then a `Glass/Border` rule.
- Gap between cards: 24.
- Content column on agent pages: 1160 wide, 32 side padding, **52 top padding** under the tabs.
- Chat column: 664 wide, centred, 24 between messages.
- Onboarding card: 600 wide, centred.

**Radius**

| Token | Value | Use |
|---|---|---|
| `Medium` | 8 | Buttons, chips, nav items, logo tile |
| `Large` | 12 | Cards, bubbles, inputs, option cards, composer |
| `Circle` | 1000 | Account pills, avatar, theme switch, logo circles |

**Sizes:** top bar 56 high. Nav item 34 high. Pills and avatar 34. Buttons ≈41 (12 vertical padding). Icons 16 (14 inside buttons, 13 for node "kind" icons). Status dots 8–9. Mascot is 68 in the agent header, 40 in chat and 120 as the hero on onboarding.

---

## 5. The glass recipe (depth)

Every raised surface uses the same four layers. Use them together; leaving one out makes the surface look flat or cheap.

```css
/* Glass card */
border: 1px solid #E6E1DC;
border-radius: 12px;
background: linear-gradient(160deg, #FFFFFF 14%, #FDFCFB 86%);
box-shadow:
  0 5px 18px 0 rgba(74, 52, 42, 0.05),        /* soft warm drop */
  inset -4px -6px 22px 0 rgba(143, 128, 117, 0.06); /* warm inner shade, bottom-right */
```

The hero figures card uses the same recipe with a warmer gradient end (`#FFFBF9`) and an orange-tinted inner shade (`rgba(240,118,79,0.05)`).

```css
/* Dark primary button ("Run now", "Publish", "Sign in", "Open Telegram") */
border-radius: 8px;
padding: 12px 20px 12px 16px;
background: linear-gradient(180deg, #4A433E 0%, #2A2522 50%, #1B1816 100%);
color: #FFFFFF;
box-shadow:
  0 3px 9px 0 rgba(31, 28, 26, 0.20),
  inset 0 -3px 6px 0 rgba(255, 157, 92, 0.16),   /* faint orange glow at the base */
  inset 0 1.2px 0.8px 0 rgba(255, 255, 255, 0.34); /* top lip highlight */
```

```css
/* Orange button: only the key onboarding action and the chat send button */
background: linear-gradient(180deg, #FFB381 0%, #F76808 50%, #BD4B00 100%);
color: #F3F3F3;
/* same two inset shadows as the dark button */
```

```css
/* Secondary button / pill ("Add files", "Test run", restaurant switcher) */
border: 1px solid #E2E2E2;  /* pills use Glass/Border #E9E5E2 */
background: linear-gradient(180deg, #FFFFFF, rgba(248, 244, 241, 0.9));
box-shadow:
  0 2px 6px 0 rgba(74, 52, 42, 0.06),
  inset 0 -2px 5px 0 rgba(168, 154, 144, 0.16);
```

```css
/* User chat bubble */
border-radius: 12px;
padding: 8px 16px;
background: linear-gradient(180deg, #F3EFEC, #EAE5E1);
box-shadow:
  inset 0 -2px 5px 0 rgba(168, 154, 144, 0.18),
  inset 0 1.2px 0.8px 0 rgba(255, 255, 255, 0.95);
```

Shadows are always **warm brown** (`#4A342A`, `#8F8075`, `#A89A90`), never neutral grey or black.

---

## 6. Layout

### App shell (agent pages)
- **Top bar** (56) sits on the page. The KoreFi logo is on the left. On the right are the restaurant pill (orange 22px logo tile + name + chevron) and a round profile button.
- Below it, a **single framed panel** inset 12px from the window edges, with a 1px border and rounded corners. It holds:
  - **Sidebar** (220) on a warm off-white tint. A small "Workspace" label with a collapse icon, then Home, New chat, Search chats, Agents and Dashboards. My restaurant, Integrations and Settings are pinned at the bottom. Items are 34 high with a 16px icon. Inactive items are secondary grey. The active item gets the `Glass/Selected` fill, primary text and Medium weight.
  - **Main** (white). The header has the breadcrumb on the left (secondary / secondary / Medium primary). On the right are the controls: "Runs on its own" switch, a `···` more menu and one dark primary button. Under that are the tabs (Overview / Workflow / Runs, 28 apart, a 2px orange underline on the active one), then a full-width bottom border.

### Onboarding and welcome chat
- No sidebar. The top bar has the logo on the left, a **3-step stepper** in the centre (Website and files → Messages → Check the details) and the theme switch + "Sign out" pill on the right.
- Stepper states: done = green check, now = orange ring with a dot, next = grey ring. A thin grey line joins the steps.
- Content is a single centred column with the composer pinned to the bottom.

### Sign in
- Split 50/50. The left side is plain white with the form (360 wide). The right side is a rounded `Glass/Page` panel with soft coloured blurs (peach, pink, mint), a large 3D crumb at the top, the headline, and one glass card that lists the three teams.

---

## 7. Components

**Figures card.** Two columns divided by a `Glass/Border` rule. Each column has a secondary 14px label above a 36px Jumbo value. A value that reports a problem uses the danger colour ("Stopped").

**Card with title row.** An 18px title on the left and a link in clickable orange on the right (Edit / Open / All runs). A hairline divider sits under the row.

**Step timeline ("How it works").** A 9px dark dot with a 1px `#C7C7C7` connector down to the next step, and the step name in Body Bold. A failed step turns the dot and text red and adds "· Stopped here" in Regular.

**Run row.** 8px status dot (green worked / red stopped), status word in Medium (red when stopped), date in secondary, chevron. Rows are split by `Glass/Border` hairlines. On the Runs tab a row expands into a tinted inset panel. Each step there gets a green ✓, red ⓘ or grey – icon, the step name, and a plain sentence about what happened. The panel ends with a "Show on the workflow" link.

**Workflow canvas.**
- The background is light warm grey with a dot grid.
- Above each node is a "kind" label: 13px icon + Body/Small text (KoreFi data, AI, Dashboard, Telegram).
- Node cards are 232 wide with a 12px radius. They use a translucent glass gradient (`rgba(255,255,255,.92) → rgba(251,249,247,.74)`) with `backdrop-filter: blur(4px)`. Inside: the name in Body Bold, a one-line description or figures as label/value pairs in Body/Small, and a status line (✓ Worked / ⓘ Stopped here / – Didn't run).
- A failed node gets a **2px danger border**.
- Edges are thin grey curves with small round ports. Edges after a failure are dashed.
- A floating pill at the top left gives the run state ("● Last run, Dec 10: stopped at step 4"). A floating pill at the bottom centre holds "+ Add a step", zoom and fit.

**Step inspector (right panel, ≈380).**
- Header: "4. Write the update", with prev/next/close.
- Error callout on `--color-danger-lightest`: red ⓘ title "Stopped on Dec 10 at 8:02 AM", then a plain explanation.
- Then labelled fields with Body/Small labels: What it does (select), Works from (tinted chips naming earlier steps), Instructions (textarea), If it fails (select).
- Footer: a secondary hint "Doesn't change anything live" and a dark "Try this step" button.

**Chat.**
- KoreFi's messages have the 40px mascot on the left and plain text, with no bubble. A small status line ("✓ Found 2 outlets…", secondary) can sit above the message.
- User messages are right-aligned warm bubbles. File chips sit below them.
- Structured replies go inside a glass card, either a two-column key/value table (Medium label, value) or a choice group.
- Quick replies are a dark primary button plus a secondary button ("Looks right, finish" / "Add an outlet").
- Under a card, tertiary text links ("Copy the link for my phone", "Skip for now") sit in secondary grey, 24 apart.

**Choice group.** Two option cards side by side. Each has a 36px white logo circle, a Medium title and a Body/Small sub-line. The selected card gets a 1.5px `#BD4B00` border and a peach gradient. The card ends in an action bar: helper text on the left and a primary button on the right.

**Composer.** A 664-wide glass card with a 12px radius: upload icon, placeholder, and a square send button. The send button is orange in Messages and dark on later screens.

**File chip.** White, 1px `#E2E2E2`, 8px radius, 8/12 padding, file icon + name + optional ×.

**Switch.** 32 × 20, dark when on. It is always next to a plain-English label ("Runs on its own").

**Theme switch.** A segmented pill with Light, Dark and System icons (28px each). The current one uses the `Glass/Selected` fill.

---

## 8. Mascots

The KoreFi agent family is the only illustration in the product.
- **KoreFi** is an orange tortilla-chip character with a chef's hat. It appears in onboarding and chat.
- Each of the three teams has a blob: **Operations** (red/coral), **Finance** (blue/violet, calculator), **Growth** (green).
- Detail level depends on size. At 64px and up, show the full body with hands and legs. At 40–56px, show the body and the prop. At 32px and below, show the face only.
- Moods: Idle → Noticed (on hover) → Working → Done. When a run stops, the agent looks worried, as on the Runs page.
- Mascots sit next to the heading. They never go inside cards or tables.

---

## 9. Voice (copy is part of the design)

- Short, plain sentences an owner would say: "Runs on its own", "Worked", "Didn't run", "Stopped here", "Try this step", "Read it for me", "Skip for now".
- KoreFi speaks in the first person during onboarding ("Add your website or any files. I'll fill in the rest.").
- Errors say what happened and what KoreFi already did: "The AI service didn't answer. KoreFi tried 3 times, then stopped." Avoid codes and jargon.
- Say what the screen means, not what it does: "The last run stopped" + "Your dashboard still shows the update from Dec 2."
- Dates are friendly and short ("Thu 8:00 AM", "Dec 10", "Wed, Dec 2, 4:12 PM"). Durations look like "2 min" or "14 sec".

---

## 10. Do and don't

**Do**
- Use the glass card recipe for every raised surface.
- Keep one primary (dark) button per header. Use orange fill only for the single key onboarding action or the send button.
- Show status with a dot or icon plus a word, coloured green or red. Neutral states ("Didn't run") are grey with a dash.
- Leave plenty of air: 52px above the first content block, and 24px between cards.

**Don't**
- Use pure grey or black shadows, or hard 1px drop shadows.
- Use bold (600+) or all-caps labels.
- Put coloured backgrounds behind whole sections. Colour stays on small elements: dots, borders, one button.
- Use more than one accent colour on a screen (red and green are status colours and don't count as accents).

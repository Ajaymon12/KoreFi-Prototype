# Design QA

Review the actual Figma result, not merely the intended plan. Classify findings as blocker, major, or minor; repair blockers and majors within the requested scope before handoff.

## Message and conversion

- First viewport explains product, audience/job, outcome, and primary action.
- One CTA is visually dominant; repeated CTAs use consistent wording.
- Claims match supplied evidence.
- Proof is real, relevant, and placed near the claim or objection it supports.
- Section order forms a clear decision path without redundant ritual sections.

## Visual hierarchy and craft

- One coherent creative direction survives across all sections.
- The squint test reveals the intended hierarchy.
- Display, body, labels, and controls use a consistent type system.
- Body text is readable; prose measure and line height are comfortable.
- Spacing within groups is smaller than spacing between groups.
- Color and effects support meaning; accents do not compete.
- Radius, borders, shadows, iconography, and product framing are consistent.
- Product screens are crisp, faithful, intentionally cropped, and tied to nearby content.
- No generic filler, accidental template patterns, or decorative element without a job.

## UX and accessibility

- Navigation and section context are understandable without prior explanation.
- Buttons and links look interactive and use clear labels.
- Text/control contrast meets WCAG AA where measurable.
- Essential behavior does not depend on color or hover alone.
- Interactive targets are at least 44×44px.
- Focus, error, loading, success, expanded, and disabled states are specified where relevant.
- Reading and focus order remain logical in responsive variants.
- Motion has a purpose and a reduced-motion alternative.
- No manipulative urgency, hidden costs, confirm-shaming, or obscured material terms.

## Responsive matrix

Inspect every requested breakpoint and the states relevant to the page. At minimum check:

- Header/navigation open and closed.
- Hero with real headline and CTA lengths.
- Product imagery/media.
- Card/grid sections with longest content.
- Forms, pricing, FAQ, final CTA, and footer when present.

Check clipping, overlap, unexpected wrapping, horizontal overflow, inaccessible controls, weak hierarchy, oversized empty space, and decorative effects that overwhelm content.

## Figma hygiene

- Page and frames are clearly named.
- Repeated patterns are components with useful variants/properties.
- Auto layout and constraints describe intended resizing.
- Styles/variables are reused instead of duplicated raw values.
- Layer nesting is understandable; no meaningless groups or default names remain in primary structures.
- Assets remain replaceable and editable.
- No unrelated nodes were modified.

## Final report

Return:

1. Frames inspected.
2. Blocker/major findings fixed.
3. Minor findings intentionally left and why.
4. Assumptions and placeholders.
5. Missing assets or decisions.
6. Remaining MCP or verification limitations.

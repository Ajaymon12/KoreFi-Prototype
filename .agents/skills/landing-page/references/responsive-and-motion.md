# Responsive design and motion

## Responsive composition

Design responsive behavior as a change in composition, not a proportional shrink.

Unless the user specifies other targets, define behavior for representative desktop, tablet/narrow desktop, and mobile frames. State the exact widths chosen in the handoff.

For each section, decide:

- Container width, gutters, columns, and alignment.
- Which elements wrap, stack, reorder, simplify, scroll, or become controls.
- How product screens crop or change aspect ratio.
- How display type scales and rewraps.
- Whether navigation collapses and how the CTA remains accessible.
- How decorative effects reduce or disappear on constrained devices.

Prefer intrinsic rules: auto layout, wrapping, sensible min/max dimensions, aspect ratio, and content-driven height. Do not solve overflow by hiding it globally or shrinking text below readability.

## Stress cases

Check long headlines, long CTA labels, localization expansion, missing/large media, expanded FAQ items, validation messages, pricing labels, and multi-line navigation. Confirm no clipped text, unintended overlap, horizontal scroll, inaccessible controls, or fixed/sticky content covering focused elements.

Use touch targets of at least 44×44px and do not rely on hover for essential information or actions. Preserve visible focus states and meaningful reading order.

## Motion direction

Define a single motion personality consistent with the visual direction. Record:

- One signature easing used for most motion.
- A small duration palette: quick, standard, and expressive.
- One consistent entrance behavior.
- A reduced-motion alternative.

Use motion only for one or more of these purposes:

- Feedback after an action.
- Spatial continuity or state change.
- Attention guidance.
- Progressive explanation of product behavior.
- Brand expression at a deliberate signature moment.

Entrances generally decelerate; exits accelerate; ambient loops must be seamless and subtle. Keep interaction feedback fast, section reveals controlled, and dramatic hero sequences rare. Staggers should complete quickly enough that users are not waiting for content.

## Motion annotations in Figma

For every proposed interaction, annotate:

- Trigger and target.
- Start and end state.
- Properties that change.
- Duration, delay/stagger, and easing.
- Interrupt/reversal behavior when relevant.
- Desktop/mobile differences.
- Reduced-motion behavior.
- Implementation note such as CSS, native Figma prototype transition, video, or Lottie.

Do not imply that a static Figma frame contains working production animation. Distinguish a prototype, a motion specification, and an exported animation asset.

## Lottie suitability

Recommend Lottie only for bounded vector animation such as an illustration, icon sequence, loading/success state, or branded micro-scene. Avoid it for ordinary layout transitions, text-heavy sequences, photo/video effects, complex 3D, or interactions better handled natively.

When Lottie is proposed, specify the artboard size, loop/autoplay behavior, interaction controls, approximate size budget, fallback image/state, mobile simplification, and reduced-motion alternative. Prefer simple vector shapes, restrained layer counts, and early compatibility testing.

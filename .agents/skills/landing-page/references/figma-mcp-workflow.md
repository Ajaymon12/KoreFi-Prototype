# Figma MCP workflow

MCP implementations vary. Discover the connected server's actual tools and schemas before acting. Never invent a tool name or assume write support.

## Preflight

1. Confirm the user requested creation or modification, not only review.
2. Extract the file and node/page information from the supplied URL when available.
3. List or inspect the connected Figma tools and identify read, render, create, update, and export capabilities.
4. Read the target and nearby context. Inspect existing variables, styles, components, grids, conventions, and relevant brand/product frames.
5. Confirm the target frame/page. If ambiguous, ask or request permission to create a new page such as `Landing Page — Working`.
6. Confirm the connection can write. Read-only access is not a successful production setup.

## Plan writes in bounded batches

Build in layers that are easy to inspect and repair:

1. Page/frame shell and grid.
2. Variables and styles, reusing existing ones first.
3. Core components and variants.
4. Header and hero.
5. One section family at a time.
6. Responsive variants.
7. Motion and implementation annotations.

After each batch, inspect the created nodes or render the frame. Correct hierarchy, clipping, missing assets, and auto-layout problems before adding more.

## Editable construction

- Use auto layout for repeated and responsive structures.
- Use constraints, min/max behavior, wrapping, and component properties intentionally.
- Create components for repeated navigation, buttons, badges, cards, tabs, accordions, logo items, pricing blocks, form controls, and other repeated patterns.
- Create variants only for meaningful state or size differences.
- Prefer semantic variables/styles over repeated raw values.
- Keep layer order, names, and nesting understandable to another designer.
- Keep screenshots as replaceable image fills or placed assets, not flattened into the whole page.
- Use sections or labeled frames to communicate page structure.

## Existing systems

Reuse existing published/local styles and components when they fit the task. Do not duplicate a button or token system merely because a new one is easier. If existing rules conflict with supplied brand guidance, show the conflict and ask which source governs.

When no usable system exists, create only the foundations needed for this page. Do not turn a landing-page assignment into an unrequested enterprise design-system project.

## Write safety

- Do not delete, rename, detach, or overwrite unrelated work.
- Avoid positional edits based only on guessed node IDs.
- On an error or timeout, read the target before retrying. A write may have succeeded despite an incomplete response.
- If a batch creates duplicates, preserve the valid result and remove only the confirmed duplicate when the user-authorized toolset supports safe deletion.
- Do not alter file permissions, sharing, publishing, libraries, or ownership.

## Tool limitations

If the connected MCP cannot perform a necessary operation:

- State the missing capability precisely.
- Continue with safe operations that still produce value.
- Provide structured instructions or an asset list for the manual step.
- Never claim the Figma file is complete if the final state was not inspected.

## Final evidence

Before handoff, inspect or render every requested breakpoint and report:

- File, page, and top-level frame names.
- Components, variants, variables, and styles created or reused.
- Product/brand assets placed and any placeholders remaining.
- Frames visually inspected and any MCP limitations encountered.

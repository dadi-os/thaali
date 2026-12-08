# The status pill (WorkPill)

One object, two places: the live pill above the composer (`working`, `waiting`) and every "Worked for" / "Failed after" block in the thread. The live pill's look is the reference; blocks copy it. Khisso ports this spec.

## Shape and type
- Capsule, 32 pt tall (+1 pt rim), soft glass (veil + blur; solid glass when open or with reduced transparency), rim `sage-line` at 60%, shadow `0 1 2 /8%, 0 6 18 /8%`.
- One line, 13 pt medium, tabular numbers. Sides 14 pt (10 pt left before the flowing dots). Face: glyph, 7 pt gap, words, then quieter facts (regular weight, 85%) and a caret when it opens.
- Glyph: flowing three dots (working), none (waiting), filled bolt in sage (worked), alert (failed, error tone and rim).
- Words: `working` / `waiting` lowercase, 0.03 em tracking, sage text / muted; blocks read "Worked for 3 min · 6 tool calls · 264k tokens" in sentence case.
- Hover: tooltip with model calls, tool calls and tokens (both places). Header hover wash sage 10%. Focus ring 2 px inset.

## Opening
- Press, Enter or Space opens; Escape, pressing the pill again or (live pill) pressing anywhere outside closes. Header is a button with `aria-expanded`, body a `region`.
- One radius, shut or open: 16 pt (a 32 pt capsule is 16 all round); the shape never changes between the two (a radius that switched with a card still folding drew a giant ellipse).
- A block (in the thread) opens as its own card: the capsule takes the column's width at once and the body unfolds with one CSS transition, `grid-template-rows` 0fr to 1fr over 220 ms (`--ease`); on closing it keeps the wide width until the body has folded, then narrows. A block never opened draws no body at all; the first opening mounts it shut and opens it a frame later.
- The live pill (above the composer) never changes shape: its body is a separate card of the same glass and radius, min(column, 560) wide, that fades and rises 6 pt over 180 ms from 8 pt above the capsule; shut, it is hidden. Nothing about the composer or the thread moves.
- The live pill must take the pointer: its row is `pointer-events: none`, so the pill and its card say `pointer-events: auto` (without it nothing could be pressed with a mouse or a finger).
- The live body opens first onto Hath's presence for the agent: the activity sentence ("Now"), how long it has worked or waited, and what it waits on, as label and value rows; then, when a block runs, its entries under a hairline. It opens before any block exists and while waiting.
- Direction: a block grows down. The live pill sits over the thread above the composer, so it grows up with its header fixed (its slot is a fixed 32 pt row; the pill is anchored to its bottom).
- Body: flat rows under (over) a hairline, thoughts inline in order between the tool calls (each turn's thought, then its words, then its calls), the one thought style (never at the thread's root or above a pill; every thought belongs to a block, live ones in the live pill's body): italic, sage rule, three lines then "Read more", trailing blank lines trimmed; never folded into a "Thought for ..." group; max height min(60% of the window, 480). A new entry fades in (200 ms, opacity only). The live body follows its newest line unless the reader scrolled up.
- Reduced motion: every transition and animation is off (`prefers-reduced-motion`).

## Leaving the composer, landing in the thread
- The live pill is removed in the same frame the block mounts: never two pills.
- The landed block's pill fades and rises 6 pt into place over 240 ms (one CSS animation, transform and opacity only). The thread draws the block in place (no fade of its own) while the landing is pending; the scroll follows the bottom as it always does.
- No pill carried it (opening a thread, older pages): no motion. A landing waits 3 s for its block, then is forgotten.
- There is no flight from the composer's rectangle: it needed per-frame measuring of a moving layout and bought little.

## What woke a block, and what reached it
- One line above the pill says what woke the block; see the README, "Wake-cause line". It is never under the pill.
- Inside the open pill, what reached the agent from another agent is an arrival row in order with the thoughts and calls: inbox glyph and "<sender> sent a message" in ghost 12 pt, then a gray excerpt (not italic, plain rule) cut to three lines with "Read more". Messages the agent sends stay tool calls.

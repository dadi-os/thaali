# The status pill (WorkPill)

One object, two places: the live pill above the composer (`working`, `waiting`) and every "Worked for" / "Failed after" block in the thread. The live pill's look is the reference; blocks copy it. Khisso ports this spec.

## Shape and type
- Capsule, 32 pt tall (+1 pt rim), soft glass (veil + blur; solid glass when open or with reduced transparency), rim `sage-line` at 60%, shadow `0 1 2 /8%, 0 6 18 /8%`.
- One line, 13 pt medium, tabular numbers. Sides 14 pt (10 pt left before the flowing dots). Face: glyph, 7 pt gap, words, then quieter facts (regular weight, 85%) and a caret when it opens.
- Glyph: flowing three dots (working), none (waiting), filled bolt in sage (worked), alert (failed, error tone and rim).
- Words: `working` / `waiting` lowercase, 0.03 em tracking, sage text / muted; blocks read "Worked for 3 min · 6 tool calls · 264k tokens" in sentence case.
- Hover: tooltip with model calls, tool calls and tokens (both places). Header hover wash sage 10%. Focus ring 2 px inset.

## Opening
- Press, Enter or Space opens; Escape or press again closes. Header is a button with `aria-expanded`, body a `region`.
- No JS animation, no measuring. Opening makes the capsule its open card at once (radius 18, the column's width for a block, min(column, 560) for the live pill) and the body unfolds with one CSS transition: `grid-template-rows` 0fr to 1fr over 220 ms (`--ease`). A block never opened draws no body at all; the first opening mounts it shut and opens it a frame later.
- Direction: a block grows down. The live pill sits over the thread above the composer, so it grows up with its header fixed (its slot is a fixed 32 pt row; the pill is anchored to its bottom).
- Body: flat rows under (over) a hairline, thoughts inline in order between the tool calls (each turn's thought, then its words, then its calls), the one thought style (never at the thread's root or above a pill; every thought belongs to a block, live ones in the live pill's body): italic, sage rule, three lines then "Read more", trailing blank lines trimmed; never folded into a "Thought for ..." group; max height min(60% of the window, 480). A new entry fades in (200 ms, opacity only). The live body follows its newest line unless the reader scrolled up.
- Reduced motion: every transition and animation is off (`prefers-reduced-motion`).

## Leaving the composer, landing in the thread
- The live pill is removed in the same frame the block mounts: never two pills.
- The landed block's pill fades and rises 6 pt into place over 240 ms (one CSS animation, transform and opacity only). The thread draws the block in place (no fade of its own) while the landing is pending; the scroll follows the bottom as it always does.
- No pill carried it (opening a thread, older pages): no motion. A landing waits 3 s for its block, then is forgotten.
- There is no flight from the composer's rectangle: it needed per-frame measuring of a moving layout and bought little.

## What woke a block, and what reached it
- A reminder that started a block is a one-line marker above the pill, outside it: 12 pt, ghost ink, centred, the reminder's plain title (`reminder_title`) or "Reminder" without one. It is not a bubble; the pill follows it.
- A block with no thread message directly above it that an agent (or Hath) woke carries a faint line under the pill, 11.5 pt ghost, centred: "Woken by statement-helper" / "Woken by Hath".
- Inside the open pill, what reached the agent from another agent is an arrival row in order with the thoughts and calls: inbox glyph and "<sender> sent a message" in ghost 12 pt, then a gray excerpt (not italic, plain rule) cut to three lines with "Read more". Messages the agent sends stay tool calls.

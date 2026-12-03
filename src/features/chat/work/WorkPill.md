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
- The capsule's width eases from its own width to `min(column, 560)` (live pill) or the column (block), radius 999 to 18, over 280 ms (`EASE`); the body's height eases 260 ms and fades in 180 ms after 80 ms.
- Direction: a block grows out to the sides and down. The live pill sits over the thread above the composer, so it grows up with its header fixed in place (a spacer keeps the row's size).
- Body: flat rows under (over) a hairline, thoughts inline in order between the tool calls (each turn's thought, then its words, then its calls), the one thought style (never at the thread's root or above a pill; every thought belongs to a block, live ones in the live pill's body): italic, sage rule, three lines then "Read more", trailing blank lines trimmed; never folded into a "Thought for ..." group; max height min(60% of the window, 480). The live body follows its newest line unless the reader scrolled up.
- Reduced motion: every transition is instant.

## Leaving the composer, landing in the thread
- While the live pill carries a block it reports its rectangle. When the block closes and the thread draws it, the block's pill starts at that rectangle (same centre, same bottom edge, same width) and travels to its slot over 420 ms (`EASE`), width easing to its own. The offset from the slot is re-read every frame (progress eases 1 to 0 against the slot's current place), so the thread's own scrolling to the bottom during the flight never leaves the pill off its slot or makes it jump; a flight is stopped if the pill unmounts. The live pill is removed in the same frame the block mounts: never two pills.
- The face crosses over: the old face (`working` and dots) fades out in the first 160 ms, the new one (`Worked for ...`) fades in from 100 ms.
- The thread draws the block in place (no fade of its own) while the flight is pending; the scroll follows the bottom as it always does.
- If the slot is off screen (the reader scrolled up), the block fades and rises 6 pt into place over 280 ms; nothing scrolls.
- No pill carried it (opening a thread, older pages): no motion.
- A flight waits 3 s for its block, then is forgotten.

## What woke a block, and what reached it
- A reminder that started a block is a one-line marker above the pill, outside it: 12 pt, ghost ink, centred, the reminder's plain title (`reminder_title`) or "Reminder" without one. It is not a bubble; the pill follows it.
- A block with no thread message directly above it that an agent (or Hath) woke carries a faint line under the pill, 11.5 pt ghost, centred: "Woken by statement-helper" / "Woken by Hath".
- Inside the open pill, what reached the agent from another agent is an arrival row in order with the thoughts and calls: inbox glyph and "<sender> sent a message" in ghost 12 pt, then a gray excerpt (not italic, plain rule) cut to three lines with "Read more". Messages the agent sends stay tool calls.

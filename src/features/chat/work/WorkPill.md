# The status pill (WorkPill)

One object, two places: the live pill above the composer (`working`, `waiting`) and every "Worked for" / "Failed after" block in the thread. The live pill's look is the reference; blocks copy it. Khisso ports this spec.

## Shape and type
- Capsule, 32 pt tall (+1 pt rim), soft glass (veil + blur; solid glass when open or with reduced transparency), rim `sage-line` at 60%, shadow `0 1 2 /8%, 0 6 18 /8%`.
- One line, 13 pt medium, tabular numbers. Sides 14 pt (10 pt left before the flowing dots). Face: glyph, 7 pt gap, words, then quieter facts (regular weight, 85%) and a caret when it opens.
- Glyph: three dots, one mark in two poses: flowing left to right (working) or parked, evenly spaced on the line at 70% opacity (waiting). The dots glide between the poses over 420 ms (smoothstep) while the flow slows to a stop or picks up, so the mark never jumps; reduced motion changes pose at once. Filled bolt in sage (worked), alert (failed, error tone and rim).
- Words: `working` / `waiting` lowercase (both seven letters, so the pill keeps its width), 0.03 em tracking, sage text in both: waiting is the same pill with the same rim and wash, never a muted or separate one; the word fades in over 220 ms when it changes; blocks read "Worked for 3 min · 6 tool calls · 264k tokens" in sentence case.
- Hover: tooltip with model calls, tool calls and tokens (both places). Header hover wash sage 10%. Focus ring 2 px inset.

## Tabs and terminals (live pill)
- After the word, before the caret: a stack of bare 13 pt icons, one per browser tab or terminal the agent holds that is working or idle (a closed or expired tab, and an asleep, stopped or finished task, is simply gone). No chip, fill or badge.
- Order: most recently steered first. The newest is in front (left) and whole; each one after it sits 5 pt further right behind the last, so only its right edge shows past a 1.5 pt clear line, like windows in a pile. 1, 3 and 5 icons take 13, 23 and 33 pt. At most 4 icons, then a quiet "+N" (11 pt, 70%); exactly one over the cap is drawn instead of "+1".
- Working: full ink (the pill's sage text). Idle: 45% opacity. Nothing else tells them apart.
- Pointing at the stack or tabbing into it spreads it to a 22 pt pitch (the pill widens from its centre, on the reorder spring); it shuts 180 ms after the pointer leaves. Spread, each icon is a button the height of the pill: hover turns it ink, its tooltip gives the name (tab title, or what the terminal is for; two lines at most) and under it the state and place ("working · chase.com", "idle · 23m · ~/projects/nas"). A press opens the tab (as a `tab://` link does) or the terminal's modal. A touch spreads the stack first; the next touch opens; a touch elsewhere shuts it. The "+N" is not a button: a press there opens the pill, whose card lists them all.
- When the order changes the icons glide to their new places on the reorder spring, and the one that came forward lifts 5 pt over the others as it passes (320 ms), like a carousel turning. A new one fades and scales in at its place; a closed one fades out. Reduced motion places everything at once.
- The pill's button is a layer under its face (the face lets the pointer through), so the icons are buttons beside it, never inside it. Screen readers get a group ("5 tabs and terminals") of buttons named "Open tab: Statements, working".
- The conversation list keeps its two single glyphs (a browser, a terminal, while one is working): a row is one button that opens the thread, so a stack of smaller targets inside it would fight the row, and six agents' stacks down the rail would be noise.

## Links in the open card
- Under the status, a second section in the same style (ghost 12 pt label "Tabs and terminals", "Tabs" or "Terminals", with the count on the right): one row per tool in the stack's order, icon (faint when idle), name as a link, then state and place in ghost at the row's end. The whole row opens it. Four rows, then "Show N more" in place.
- Every link is the chat link: a sage word, a line drawn under it on hover or focus, the text turning ink; never a raw address. A tab and a file are the very links a message carries (favicon or file glyph; "Tab closed" and "File removed" struck through when gone).
- "Waiting on" rows: an agent's name opens its thread; a helper opens its tab (a browser run's page or a terminal's shell) in the page region.
- Tool call rows: a path under the dadi home is a file link (shown from the home down; the explorer opens); `send_message`, `get_agent`, `get_messages` and `get_logs` name their agent as a link to its thread (never Ankur, the agent itself, or an id Hath does not list); `web_fetch` links its page (opens outside the app); `steer_browser` names its tab by title and `steer_terminal` / `stop_task` their terminal, before the words of the steer. An arrival row's sender is a link to that agent's thread.
- No link (no target exists): reminders, memory calls, web searches, Chaavi, Planner.

## Opening
- Press, Enter or Space opens; Escape, pressing the pill again or (live pill) pressing anywhere outside closes. Header is a button with `aria-expanded`, body a `region`.
- One radius, shut or open: 16 pt (a 32 pt capsule is 16 all round); the shape never changes between the two (a radius that switched with a card still folding drew a giant ellipse).
- A block (in the thread) opens as its own card: the capsule takes the column's width at once and the body unfolds with one CSS transition, `grid-template-rows` 0fr to 1fr over 220 ms (`--ease`); on closing it keeps the wide width until the body has folded, then narrows. A block never opened draws no body at all; the first opening mounts it shut and opens it a frame later.
- The live pill (above the composer) never changes shape: its body is a separate card of the same glass and radius, min(column, 560) wide, that fades and rises 6 pt over 180 ms from 8 pt above the capsule; shut, it is hidden. Nothing about the composer or the thread moves.
- The live pill must take the pointer: its row is `pointer-events: none`, so the pill and its card say `pointer-events: auto` (without it nothing could be pressed with a mouse or a finger).
- The live card has a pinned top and a scrolling body. The pinned top (never scrolls, 12 pt above and 10 below, hairline under it when a body follows) is Hath's presence for the agent: a first line with a ghost 12 pt label on the left and the time in the state on the right (tabular), then the facts. Working: label "Now", then the activity sentence in ink 13 pt (no label "Working for"; a working agent with no sentence reads "Working"). Waiting: label "Waiting on" and one row per target, the name in ink (agent id, or "browser helper") and a ghost detail on the right (page and status), never wrapping the name; "Waiting" alone with Hath's own sentence when it names no target. Nothing is shown for a stateless gap. The body under it (entries, thoughts, calls, max min(60% of the window, 480)) is identical working or waiting: a waiting agent keeps the block it ended with in the pill (the thread does not draw that block until the pill lets it go), so the same entries stay under the status. With no block the card is the pinned top alone. The card opens before any block exists.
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

## Transitions
- working <-> waiting: the same element. The dots glide between flowing and parked, the word fades in, the pinned top swaps its facts (the card grows or shrinks from its anchored bottom edge; the capsule does not move or change width), the body does not change.
- worked block -> working: nothing happens to the block in the thread; the live pill rises in above the composer (fade and 6 pt rise, 280 ms), with the wake-cause line directly above it.
- working or waiting -> worked: the live pill leaves in the frame the block mounts; the block lands (fade and 6 pt rise over 240 ms) saying the live pill's last word ("working" / "waiting"), rubs it out from the end (16 ms a character after a 140 ms beat), then types "Worked for 3 min . 6 tool calls . 264k tokens" in (the whole typing within 520 ms; the capsule grows from its centre as it types). Reduced motion: the final text at once, no animation.
- waiting -> new work in a new block: the live pill carries on as the new block; the old block lands in the thread, rewriting "waiting" as above.
- The wake-cause line above the live pill is the same line that sits above its block in the thread; it never sits under either.

## Data Khisso needs from Hath (not sent today)
- When each helper task was last steered. Hath records every steer (`helper_steers`) but `sessions.tasks` carries only `last_activity`, which also moves when the helper acts on its own. The stack orders terminals by `last_activity` and tabs by Nas's `last_used_at` (the start or end of a steer, or Ankur's own input). A `last_steered_at` on each task would make the order exact.
- Which tab a browser run works in, and the tab's title: `sessions.tasks` has neither, so Thaali reads the agent's tabs from Nas's browsing tree (the tabs of the workspace the agent owns). Khisso needs the same tree, or `tab` and `title` on the task.
- The wake cause (reminder, agent, one of Hath's reports) before the block has an entry: the line can only be drawn once the block's first entry arrives.
- When the agent was dispatched (the original task's time) and its open asks after check-ins; today "how long" is the presence `since`, which restarts on each state change.

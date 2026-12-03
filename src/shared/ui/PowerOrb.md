# The power orb (PowerOrb)

One control for the top-rail power button and the Connect button on the mark screen. Khisso ports this spec.

## Shape
- A circle, 28 pt in the top rail (window controls' row, opposite them), 56 pt on the mark screen. The power glyph (the shared `power` icon, line weight) sits centred at 42% of the diameter.
- Light theme: green sphere, glyph white. Dark theme: brighter green sphere, glyph near-black (#0f2414).
- Gradient: highlight at the top (50% x, 22% y) `#9fd49a`, body `#4f9d58`, base `#2f7a3e` (dark theme `#b4e8ae` / `#5fb668` / `#3a8c48`).
- Soft inner shadow and highlight: inset top rim `rgb(255 255 255 / 55%)` 1.5 pt, inset bottom shade `rgb(20 70 30 / 35%)` 3 pt blur 5, a contact shadow `0 1 1`, a drop shadow `0 4 10` green 35%.

## On and off
- **On** (connected): lit. The orb carries a green glow `0 0 14 rgb(111 190 110 / 45%)` and the glyph glows (white drop shadow 3 pt). Accessible name "Power off dadi".
- **Off** (stopped: failed, disconnected, off): dim and desaturated (saturation 35%, grey-sage gradient `#c9d0c6` / `#a3ac9f` / `#8a9386`; dark theme `#4a5047` / `#3c4239` / `#2f342d`), no glow, the glyph at 70% opacity. Accessible name "Connect to dadi".
- On and off crossfade over 260 ms (`--ease`); reduced motion changes instantly.

## Pressing
- Pushed in while pressed: translate down 1 pt and scale 0.94 in 70 ms; the drop shadow and glow go, the inset shade deepens (`inset 0 3 6 rgb(15 50 25 / 50%)`), the highlight thins.
- Released: springs back over 160 ms (`--ease`; Khisso: a spring with a little overshoot, response 0.25, damping 0.7).
- Reduced motion: no transform or timing change, only the shadow swap.

## Accessibility
- A real button with `aria-label` and `title`. Focus ring: 2 pt `--focus-ring` (sage) 3 pt outside the orb. On the mark screen it takes focus when it appears.
- Never the only cue of the state: the mark screen shows the mark at rest, the rail button's name changes.

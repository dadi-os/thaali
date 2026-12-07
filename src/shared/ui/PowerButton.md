# The power button (PowerGlass)

One control for the top-rail power button and the Connect button on the mark screen. Khisso ports this with its native Liquid Glass, tinted green.

## Shape
- A circle of one quiet glass surface: 22 pt in the top rail (opposite the window controls); 112 pt on the mark screen, where it is the hero (same style, just larger). The `power` glyph (line weight) at 42% of the diameter, rounded to an even size (14 pt in the rail, 48 pt on the mark screen) so it is centred on whole pixels.
- Only: the app's veil `--glass-veil` with backdrop blur `--glass-blur`, a 1 pt rim `--glass-border`, the glyph. No shadow, glow, sheen, specular edge or gradient. It sits in the same family as the other controls: `--fast` (180 ms) on `--ease`, a soft hover wash, a 0.97 press.

## On the mark screen (stopped states)
- The mark (દાદી, 96 pt) and the 112 pt power button are one group, 24 pt apart, centred together on the window (the combined block's middle on the window's middle, within a few pt), not the mark centred with the button hanging below. Forget this device is a quiet text button at the bottom edge, centred, 24 pt up.
- During the launch check the mark is alone at the centre and breathes. When the check finds the tunnel down, the button's room opens (136 pt), the group re-centres, and the mark glides up on its one spring (the mark's glide, 0.9 s, smooth, no bounce) while the button fades in 8 pt below its place (0.4 s after 0.35 s). Forget fades in after 0.7 s.
- Pressing power reverses it: the button fades out (0.12 s), the room closes and the mark glides back to the centre and breathes again. Reduced motion: all of it is instant.

## Tint and neutral (colour is not state)
- **Neutral** (the top-rail button, connected): veil only, glyph in `--ink-muted`. Name "Power off dadi".
- **On / inviting** (the big mark-screen button): the same surface with a faint green tint (`#3fa35a` 12% into the veil, rim 24%), glyph a green-leaning ink (70% green into `--ink`). Name "Connect to dadi". Dark: green `#5fcf7e`, same percentages; nothing else changes between themes (the veil and rim tokens carry it).

## Dark theme background
- The ground's pools (sage, cool, warm) are the same nine, the same sizes and drift as light, with their strength scaled by `--bloom-gain`: 1 in light, 0.45 in dark (was 0.8), so dark reads as mostly one calm base surface with a faint hue, like light.

## Motion (every change eases; nothing jumps)
- Hover in and out: background (tint +8%, on +6 more), rim, glyph colour to `--ink` (neutral only; the tinted glyph keeps its green), and a 1.02 lift, all over 180 ms `--ease`.
- Press: scale 0.97 over 90 ms; release springs back over 220 ms with a small overshoot (`cubic-bezier(0.34, 1.4, 0.64, 1)`).
- Focus ring: the 2 pt outline fades in over 180 ms (`outline-color`), 3 pt outside the circle.
- On/off: tint, rim and glyph colour crossfade over 180 ms.
- Reduced motion: no scale; 120 ms linear fades of colour only.

## Fallbacks and accessibility
- Reduced transparency: no blur; a solid `--glass-solid` face with the same tint.
- A real button with `aria-label` and `title` carrying the state in its name (on/off is not colour alone). Focus ring as above. On the mark screen it takes focus when it appears.
- iOS: a native glass button style tinted green when on, the default clear glass when off; the system supplies the press response and reduced-transparency fallback.

# The power button (PowerGlass)

One control for the top-rail power button and the Connect button on the mark screen. Khisso ports this with its native Liquid Glass, tinted green.

## Shape
- A circle of glass: 22 pt in the top rail (opposite the window controls); 112 pt on the mark screen, where it is the hero. The `power` glyph (line weight) at 42% of the diameter.
- Glass as the app's own: veil `--glass-veil`, backdrop blur `--glass-blur` (24) with saturation 1.6, a 1 pt rim `--glass-border`, a light specular edge (inset 1 pt white at 70%) and a soft top-down sheen (white 55% fading out by 55%), a faint drop shadow `0 1 2` and `0 4 12`.

## On the mark screen (stopped states)
- The mark (દાદી, 96 pt) and the 112 pt power button are one group, 24 pt apart, centred together on the window (the combined block's middle on the window's middle, within a few pt), not the mark centred with the button hanging below. Forget this device is a quiet text button at the bottom edge, centred, 24 pt up.
- During the launch check the mark is alone at the centre and breathes. When the check finds the tunnel down, the button's room opens (136 pt), the group re-centres, and the mark glides up on its one spring (the mark's glide, 0.9 s, smooth, no bounce) while the button fades in 8 pt below its place (0.4 s after 0.35 s). Forget fades in after 0.7 s.
- Pressing power reverses it: the button fades out (0.12 s), the room closes and the mark glides back to the centre and breathes again. Reduced motion: all of it is instant.

## Tint and neutral (colour is not state)
- **Neutral** (the top-rail button, connected): clear glass, no green, glyph in muted ink, so it blends with the rail's other controls. Name "Power off dadi". It is the same construction as the tinted one, just untinted.
- **Tinted** (the big mark-screen button): green-tinted glass (`#3fa35a` mixed 34% into the veil, rim mixed 68%), glyph deep green `#14502a` and crisp with a soft green glow, green-tinted shadow: an invitation to connect. Name "Connect to dadi".
- Dark theme: the same construction; tint `#5fcf7e` at 30%, glyph `#c9f5d5`, sheen white 16%. Checked after the dark background was calmed (below): it reads fine and was not re-tuned.
- States change over 240 ms (`--ease`); reduced motion changes instantly.

## Dark theme background
- The ground's pools (sage, cool, warm) are the same nine, the same sizes and drift as light, with their strength scaled by `--bloom-gain`: 1 in light, 0.45 in dark (was 0.8), so dark reads as mostly one calm base surface with a faint hue, like light.

## Pressing
- Hover: the sheen brightens and the tint adds 6%.
- Press: scale 0.94 over 120 ms, released back the same; no heavy shadow change. Reduced motion: no scale.

## Fallbacks and accessibility
- Reduced transparency: no blur; a solid `--glass-solid` face with the same tint.
- A real button with `aria-label` and `title` carrying the state in its name (on/off is not colour alone). Focus ring 2 pt `--focus-ring` 3 pt outside the circle. On the mark screen it takes focus when it appears.
- iOS: a native glass button style tinted green when on, the default clear glass when off; the system supplies the press response and reduced-transparency fallback.

import { iconPath, type IconFit, type IconName } from "../../ui/Icon";
import { pathBounds } from "./pathBounds";

/** How far a glyph's path extent (its longer side, in grid units) is brought to, so every glyph reads about as large as the next. */
const GLYPH_EXTENT = 15.5;
const MIN_SCALE = 0.85;
const MAX_SCALE = 1.2;

const fits = new Map<IconName, IconFit>();

/** The shift and scale that put a glyph's drawn box in the middle of its tile at a common size; measured from the path once. */
export function glyphFit(name: IconName): IconFit {
  let fit = fits.get(name);
  if (!fit) {
    const box = pathBounds(iconPath(name));
    fit = { cx: box.cx, cy: box.cy, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, GLYPH_EXTENT / Math.max(box.width, box.height))) };
    fits.set(name, fit);
  }
  return fit;
}

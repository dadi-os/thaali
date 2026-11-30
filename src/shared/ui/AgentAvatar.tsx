import { useEffect } from "react";
import { agentHue, agentInitials } from "../lib/agentIcon/appearance";
import { isAgentIconKey } from "../lib/agentIcon/catalogue";
import { AGENT_ICON_GLYPHS } from "../lib/agentIcon/glyphs";
import { logLine } from "../lib/log";
import { pathBounds } from "../lib/agentIcon/pathBounds";
import { Icon, iconPath, type IconFit, type IconName } from "./Icon";

/** The tile sizes in px: a list row's, a rail row's, a sheet's, an empty thread's. */
export type AgentAvatarSize = 24 | 32 | 40 | 56;

/**
 * Even corner radius, glyph box and initials size of each tile size. The radius is about 36% of the tile, between the
 * row and card radii; the glyph box is 80% of it, so the drawn glyph keeps the same inset on all sides.
 */
const SHAPE: Record<AgentAvatarSize, { radius: number; glyph: number; initials: number }> = {
  24: { radius: 8, glyph: 20, initials: 11 },
  32: { radius: 12, glyph: 26, initials: 12 },
  40: { radius: 14, glyph: 32, initials: 14 },
  56: { radius: 20, glyph: 44, initials: 20 },
};

/** How far a glyph's path extent (its longer side, in grid units) is brought to, so every glyph reads about as large as the next. */
const GLYPH_EXTENT = 15.5;
const MIN_SCALE = 0.85;
const MAX_SCALE = 1.2;

const fits = new Map<IconName, IconFit>();

/** The shift and scale that put a glyph's drawn box in the middle of its tile at a common size; measured from the path once. */
function glyphFit(name: IconName): IconFit {
  let fit = fits.get(name);
  if (!fit) {
    const box = pathBounds(iconPath(name));
    fit = { cx: box.cx, cy: box.cy, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, GLYPH_EXTENT / Math.max(box.width, box.height))) };
    fits.set(name, fit);
  }
  return fit;
}

export type AgentAvatarProps = {
  /** The agent's name: its hash sets the tile's hue and its first letters stand in for a missing icon. */
  name: string;
  /** The catalogue key the agent chose; null only for an agent made before icons, shown as its initials until Hath makes the icon required. */
  icon: string | null;
  size?: AgentAvatarSize;
};

const reported = new Set<string>();

/**
 * An agent's icon in a soft rounded tile tinted by a hue from its name. A key this build cannot draw shows the initials
 * and is logged once, so the gap in the checked-in catalogue is seen rather than hidden.
 */
export function AgentAvatar({ name, icon, size = 24 }: AgentAvatarProps) {
  const known = icon !== null && isAgentIconKey(icon);
  const unknown = icon !== null && !known;
  useEffect(() => {
    if (unknown && !reported.has(icon)) {
      reported.add(icon);
      logLine("error", `agent icon "${icon}" is not in this build's catalogue`, "agent_icon_unknown");
    }
  }, [unknown, icon]);
  const shape = SHAPE[size];
  return (
    <span
      aria-hidden="true"
      className="agent-avatar"
      style={{ "--h": agentHue(name), width: size, height: size, borderRadius: shape.radius, fontSize: shape.initials } as React.CSSProperties}
    >
      {known ? <Icon name={AGENT_ICON_GLYPHS[icon]} size={shape.glyph} fit={glyphFit(AGENT_ICON_GLYPHS[icon])} /> : agentInitials(name)}
    </span>
  );
}

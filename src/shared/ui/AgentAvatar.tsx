import { useEffect } from "react";
import { isAgentIconKey } from "../lib/agentIcon/catalogue";
import { AGENT_ICON_GLYPHS } from "../lib/agentIcon/glyphs";
import { logLine } from "../lib/log";
import { glyphFit } from "../lib/agentIcon/glyphFit";
import { Icon } from "./Icon";

/** The tile sizes in px: a list row's, a rail row's, a sheet's, an empty thread's; a Now tile takes any side from 32 up. */
export type AgentAvatarSize = number;

/**
 * Even corner radius and glyph box of each tile size. The radius is about 36% of the tile, between the
 * row and card radii; the glyph box is 80% of it, so the drawn glyph keeps the same inset on all sides. Any other side
 * takes the same proportions.
 */
const SHAPE: Record<number, { radius: number; glyph: number }> = {
  24: { radius: 8, glyph: 20 },
  32: { radius: 12, glyph: 26 },
  40: { radius: 14, glyph: 32 },
  56: { radius: 20, glyph: 44 },
};

export type AgentAvatarProps = {
  /** The catalogue key the agent chose; undefined only while the agent list has not reached a conversation, which shows the bare tile. */
  icon: string | undefined;
  size?: AgentAvatarSize;
};

const reported = new Set<string>();

/**
 * An agent's icon set in a glass orb: one rounded-square material for every agent (`.agent-avatar` in primitives.css), so
 * the glyph alone tells agents apart. A key this build cannot draw shows the bare orb and is logged once, so the gap in the
 * checked-in catalogue is seen rather than hidden.
 */
export function AgentAvatar({ icon, size = 24 }: AgentAvatarProps) {
  const known = icon !== undefined && isAgentIconKey(icon);
  const unknown = icon !== undefined && !known;
  useEffect(() => {
    if (unknown && !reported.has(icon)) {
      reported.add(icon);
      logLine("error", `agent icon "${icon}" is not in this build's catalogue`, "agent_icon_unknown");
    }
  }, [unknown, icon]);
  const shape = SHAPE[size] ?? { radius: Math.round(size * 0.36), glyph: Math.round(size * 0.8) };
  return (
    <span
      aria-hidden="true"
      className="agent-avatar"
      data-size={size}
      style={{ width: size, height: size, borderRadius: shape.radius, "--r": `${shape.radius}px` } as React.CSSProperties}
    >
      {known ? <Icon name={AGENT_ICON_GLYPHS[icon]} size={shape.glyph} fit={glyphFit(AGENT_ICON_GLYPHS[icon])} /> : null}
    </span>
  );
}

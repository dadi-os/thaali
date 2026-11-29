import { useEffect } from "react";
import { agentHue, agentInitials } from "../lib/agentIcon/appearance";
import { isAgentIconKey } from "../lib/agentIcon/catalogue";
import { AGENT_ICON_GLYPHS } from "../lib/agentIcon/glyphs";
import { logLine } from "../lib/log";
import { Icon } from "./Icon";

/** The tile sizes in px: a list row's, a rail row's, a sheet's, an empty thread's. */
export type AgentAvatarSize = 24 | 32 | 40 | 56;

/** Even corner radius and glyph size of each tile size. */
const SHAPE: Record<AgentAvatarSize, { radius: number; glyph: number; initials: number }> = {
  24: { radius: 8, glyph: 15, initials: 11 },
  32: { radius: 10, glyph: 19, initials: 12 },
  40: { radius: 12, glyph: 24, initials: 14 },
  56: { radius: 16, glyph: 32, initials: 20 },
};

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
      {known ? <Icon name={AGENT_ICON_GLYPHS[icon]} size={shape.glyph} /> : agentInitials(name)}
    </span>
  );
}

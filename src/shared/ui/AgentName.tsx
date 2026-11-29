import { AgentAvatar, type AgentAvatarSize } from "./AgentAvatar";

export type AgentNameProps = {
  /** The agent's full name, such as `networking-specialist`. */
  name: string;
  /** Extra classes for size, color and weight. */
  className?: string;
  /** The name can be selected and copied; false inside a row or button that is itself pressed. */
  selectable?: boolean;
  /** The agent's icon key, or null for an agent that has none yet: given, the avatar is drawn before the name. Left out, only the name is. */
  icon?: string | null;
  /** The size of the avatar, when there is one. */
  avatarSize?: AgentAvatarSize;
};

/** An agent's full name, with its avatar when the caller has the agent's icon: it wraps at any character rather than being cut or shortened. */
export function AgentName({ name, className = "", selectable = true, icon, avatarSize = 24 }: AgentNameProps) {
  const text = (
    <span title={name} data-selectable={selectable ? "" : undefined} className={`min-w-0 [overflow-wrap:anywhere] ${className}`}>
      {name}
    </span>
  );
  if (icon === undefined) {
    return text;
  }
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2.5">
      <AgentAvatar name={name} icon={icon} size={avatarSize} />
      {text}
    </span>
  );
}

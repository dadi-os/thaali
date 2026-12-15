import { motion } from "motion/react";
import type { AgentRecord } from "../../../types/hath";
import { RISE } from "../../../shared/motion";
import { AgentAvatar } from "../../../shared/ui/AgentAvatar";
import { AgentName } from "../../../shared/ui/AgentName";
import { formatRelative } from "../../../shared/components/Thread/format";

export type ThreadEmptyProps = {
  /** Display name for the agent (header title). */
  name: string;
  /** The agent: its icon and spawn time. */
  agent: AgentRecord;
  /** Fill the composer with a starter prompt. */
  onSuggest: (text: string) => void;
};

const STARTERS = ["What are you working on?", "What can you help me with?"];

/**
 * Placeholder for an agent thread with no messages: the agent's still avatar (no pulse: nothing is happening),
 * the agent's name, and starters, centered in the pane.
 */
export function ThreadEmpty({ name, agent, onSuggest }: ThreadEmptyProps) {
  const spawned = `Spawned ${formatRelative(agent.created_at)}`;

  return (
    <motion.div
      className="flex w-full max-w-[16rem] flex-col items-center"
      {...RISE}
    >
      <AgentAvatar icon={agent.icon} size={56} />
      <AgentName name={name} className="mt-4 max-w-full text-center text-[16px] font-medium text-ink" />
      <p className="mt-1 text-[12px] text-ink-ghost">{spawned}</p>
      <p className="mt-4 text-center text-[13px] leading-relaxed tracking-[0.02em] text-ink-muted">
        No messages yet. Say hello, or start with
      </p>
      <div className="mt-3 flex w-full flex-col items-center gap-1.5">
        {STARTERS.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => onSuggest(text)}
            className="max-w-full rounded-full border border-sage-line/50 px-3 py-1.5 text-[13px] text-ink-muted transition-colors duration-fast ease-dadi hover:border-sage-line hover:bg-sage-active/40 hover:text-ink"
          >
            {text}
          </button>
        ))}
      </div>
    </motion.div>
  );
}

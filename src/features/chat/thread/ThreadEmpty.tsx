import { motion, useReducedMotion } from "motion/react";
import type { AgentRecord } from "../../../types/hath";
import { BREATH_S, EASE, RISE } from "../../../shared/motion";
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
 * Placeholder for an agent thread with no messages: the agent's avatar with a slow halo,
 * the agent's name, and starters, centered in the pane.
 */
export function ThreadEmpty({ name, agent, onSuggest }: ThreadEmptyProps) {
  const reduced = useReducedMotion() ?? false;
  const spawned = `Spawned ${formatRelative(agent.created_at)}`;

  return (
    <motion.div
      className="flex w-full max-w-[16rem] flex-col items-center"
      {...RISE}
    >
      <div className="relative flex size-[72px] items-center justify-center">
        <motion.span
          className="absolute inset-0 rounded-[24px] border border-sage-line/70"
          animate={
            reduced ? undefined : { scale: [1, 1.22, 1], opacity: [0.7, 0, 0.7] }
          }
          transition={
            reduced
              ? undefined
              : { duration: BREATH_S, repeat: Infinity, ease: EASE }
          }
          aria-hidden
        />
        <AgentAvatar name={name} icon={agent.icon} size={56} />
      </div>
      <AgentName name={name} className="mt-5 max-w-full text-center text-[16px] font-medium text-ink" />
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

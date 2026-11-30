import { AnimatePresence, motion } from "motion/react";
import { FADE } from "../../motion";
import { AgentAvatar } from "../../ui/AgentAvatar";
import { AgentName } from "../../ui/AgentName";
import { CalmLine } from "../../ui/CalmLine";
import { IconButton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

/** Height the header's glass takes from the top of the pane, which what runs under it clears. */
export const THREAD_HEADER_PX = 76;

/** Props of {@link ThreadHeader}. */
export type ThreadHeaderProps = {
  /** Back to the conversation list. */
  onBack: () => void;
  /** The agent's full name; null while it loads, which shows a breathing empty bubble. */
  title: string | null;
  /** The agent's icon key, or null for an agent that has none yet. */
  /** The agent's icon key; undefined while the agent is still loading. */
  icon: string | undefined;
  /** The quiet line under the name: what the agent is doing or thinking, or its state at rest. It always takes its line, so the bubble never changes size; null once the agent is not yet listed. */
  quiet: string | null;
  /** Why the name could not be loaded, shown in the bubble in place of it. */
  error?: string | null;
  /** The bubble is pressed, with where it is drawn; it is static text without this. */
  onOpenDetails?: (anchor: DOMRect) => void;
};

/** The name over its quiet line, each on its own line of fixed height. */
function Identity({ name, quiet, selectable }: { name: string; quiet: string | null; selectable: boolean }) {
  return (
    <span className="flex min-w-0 flex-col">
      <AgentName name={name} selectable={selectable} className="truncate leading-[19px]" />
      <CalmLine text={quiet} height={16} className="relative text-[12px] font-normal text-ink-muted" />
    </span>
  );
}

/**
 * Top of an open thread, floating over it: back as a glass circle on the left and, as a centered glass bubble that opens the agent's details,
 * the agent's avatar, its full name on one line (cut with an ellipsis when the header is narrow) and one quiet line under it. Nothing sits behind them, so messages scroll under both
 * and show through the glass.
 */
export function ThreadHeader({ onBack, title, icon, quiet, error = null, onOpenDetails }: ThreadHeaderProps) {
  const bubble = "pane-bubble max-w-full rounded-full py-[7px] pr-4 pl-[7px] text-[14.5px] leading-tight font-semibold";
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 grid shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 px-3 pt-3">
      <IconButton icon="back" label="Back to conversations" size={44} iconSize={18} onClick={onBack} className="pane-bubble pane-bubble--interactive pointer-events-auto rounded-full" />
      <div className="pointer-events-auto flex min-w-0 justify-center">
        <AnimatePresence mode="wait" initial={false}>
          {error !== null ? (
            <motion.span key="error" {...FADE} role="alert" title={error} className={`${bubble} text-error`}>
              {error}
            </motion.span>
          ) : title === null ? (
            <motion.span key="loading" {...FADE} aria-label="Loading" className={`${bubble} animate-breath h-[46px] w-32`} />
          ) : onOpenDetails ? (
            <motion.button
              key="title"
              {...FADE}
              type="button"
              onClick={(event) => onOpenDetails(event.currentTarget.getBoundingClientRect())}
              aria-label={`${title} details`}
              className={`${bubble} pane-bubble--interactive inline-flex min-w-0 items-center gap-2.5 text-left text-ink`}
            >
              <AgentAvatar name={title} icon={icon} size={32} />
              <Identity name={title} quiet={quiet} selectable={false} />
              <span className="flex flex-none text-ink-ghost"><Icon name="chevron" size={10} /></span>
            </motion.button>
          ) : (
            <motion.span key="title" {...FADE} className={`${bubble} inline-flex min-w-0 items-center gap-2.5 text-ink`}>
              <AgentAvatar name={title} icon={icon} size={32} />
              <Identity name={title} quiet={quiet} selectable />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

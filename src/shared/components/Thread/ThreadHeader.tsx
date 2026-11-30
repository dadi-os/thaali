import { AnimatePresence, motion } from "motion/react";
import { FADE } from "../../motion";
import { AgentAvatar } from "../../ui/AgentAvatar";
import { AgentName } from "../../ui/AgentName";
import { IconButton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

/** Height the header's glass takes from the top of the pane, which what runs under it clears. */
export const THREAD_HEADER_PX = 68;

/** Props of {@link ThreadHeader}. */
export type ThreadHeaderProps = {
  /** Back to the conversation list. */
  onBack: () => void;
  /** The agent's full name; null while it loads, which shows a breathing empty bubble. */
  title: string | null;
  /** The agent's icon key; undefined while the agent is still loading. */
  icon: string | undefined;
  /** Why the name could not be loaded, shown in the bubble in place of it. */
  error?: string | null;
  /** The bubble is pressed, with where it is drawn; it is static text without this. */
  onOpenDetails?: (anchor: DOMRect) => void;
  /** Open search in the thread; the magnifier on the right shows only when given. */
  onSearch?: () => void;
  /** Search is open, which the magnifier says as pressed. */
  searching?: boolean;
};

/**
 * Top of an open thread, floating over it: back as a glass circle on the left, search as one on the right and, as a centered glass bubble that opens the agent's details,
 * the agent's avatar, and its full name on one line (cut with an ellipsis when the header is narrow); what it is doing stays in the rail's rows and the popover. Nothing sits behind them, so messages scroll under both
 * and show through the glass.
 */
export function ThreadHeader({ onBack, title, icon, error = null, onOpenDetails, onSearch, searching = false }: ThreadHeaderProps) {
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
            <motion.span key="loading" {...FADE} aria-label="Loading" className={`${bubble} animate-breath h-[38px] w-32`} />
          ) : onOpenDetails ? (
            <motion.button
              key="title"
              {...FADE}
              type="button"
              onClick={(event) => onOpenDetails(event.currentTarget.getBoundingClientRect())}
              aria-label={`${title} details`}
              className={`${bubble} pane-bubble--interactive inline-flex min-w-0 items-center gap-2.5 text-left text-ink`}
            >
              <AgentAvatar icon={icon} size={24} />
              <AgentName name={title} selectable={false} className="truncate leading-[19px]" />
              <span className="flex flex-none text-ink-ghost"><Icon name="chevron" size={10} /></span>
            </motion.button>
          ) : (
            <motion.span key="title" {...FADE} className={`${bubble} inline-flex min-w-0 items-center gap-2.5 text-ink`}>
              <AgentAvatar icon={icon} size={24} />
              <AgentName name={title} selectable className="truncate leading-[19px]" />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      {onSearch ? (
        <IconButton
          icon="search"
          label="Search this thread"
          title="Search this thread (⌘F)"
          aria-pressed={searching}
          size={44}
          iconSize={17}
          onClick={onSearch}
          className="pane-bubble pane-bubble--interactive pointer-events-auto rounded-full"
        />
      ) : null}
    </div>
  );
}

import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useSize } from "../../hooks/useSize";
import { EASE, FADE, FAST_S } from "../../motion";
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
  /** Search is open: the magnifier has grown into the search field. */
  searching?: boolean;
  /** The search field's words, count and controls, drawn inside the grown capsule after its glyph while searching. */
  searchField?: ReactNode;
};

/** The header's side padding, its circles' size and the gap between them, in px. */
const PAD = 12;
const CIRCLE = 44;
const GAP = 8;
/** Below this header width the open search also covers Back, so the field keeps room for its words. */
const COVER_BACK_BELOW_PX = 380;
/** How long the magnifier takes to grow into the field and back: the disclosure's calm ease. */
const GROW_S = 0.26;

/**
 * Top of an open thread, floating over it: back as a glass circle on the left, search as one on the right and, as a centered glass bubble that opens the agent's details,
 * the agent's avatar, and its full name on one line (cut with an ellipsis when the header is narrow); what it is doing stays in the rail's rows and the popover. Nothing sits behind them, so messages scroll under both
 * and show through the glass.
 *
 * Search is one living control: pressing the magnifier (or Cmd/Ctrl+F) grows that same glass circle leftwards over the
 * header's free space into the search field, its glyph riding the capsule's leading edge to become the field's icon, while the
 * name bubble fades and slides aside (and, in a narrow rail, Back too); the field's words and controls fade in inside it.
 * Closing runs the same motion back and returns focus to the magnifier. Nothing under the header moves. Reduced motion is instant.
 */
export function ThreadHeader({ onBack, title, icon, error = null, onOpenDetails, onSearch, searching = false, searchField }: ThreadHeaderProps) {
  const bubble = "pane-bubble max-w-full rounded-full py-[7px] pr-4 pl-[7px] text-[14.5px] leading-tight font-semibold";
  const reduced = useReducedMotion() ?? false;
  const [row, size] = useSize<HTMLDivElement>();
  const magnifier = useRef<HTMLButtonElement>(null);
  const capsule = useRef<HTMLDivElement>(null);
  const wasSearching = useRef(searching);
  const open = searching && onSearch !== undefined;
  const coverBack = open && size.width > 0 && size.width < COVER_BACK_BELOW_PX;
  const grown = Math.max(CIRCLE, size.width - 2 * PAD - (coverBack ? 0 : CIRCLE + GAP));
  const grow = reduced ? { duration: 0 } : { duration: GROW_S, ease: EASE };
  const aside = reduced ? { duration: 0 } : { duration: FAST_S, ease: EASE };

  useEffect(() => {
    // Closing took the field (and the focus in it) away: the focus returns to the magnifier it grew from.
    const focused = document.activeElement;
    if (wasSearching.current && !searching && (focused === null || focused === document.body || capsule.current?.contains(focused) === true)) {
      magnifier.current?.focus();
    }
    wasSearching.current = searching;
  }, [searching]);

  return (
    <div ref={row} className="pointer-events-none absolute inset-x-0 top-0 z-20 grid shrink-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 px-3 pt-3">
      <motion.div animate={{ opacity: coverBack ? 0 : 1, x: coverBack ? -6 : 0 }} transition={aside} className={coverBack ? "pointer-events-none" : "pointer-events-auto"} aria-hidden={coverBack || undefined}>
        <IconButton icon="back" label="Back to conversations" size={44} iconSize={18} onClick={onBack} tabIndex={coverBack ? -1 : undefined} className="pane-bubble pane-bubble--interactive rounded-full" />
      </motion.div>
      <motion.div
        animate={{ opacity: open ? 0 : 1, x: open ? -12 : 0, scale: open ? 0.97 : 1 }}
        transition={aside}
        className={`flex min-w-0 justify-center ${open ? "pointer-events-none" : "pointer-events-auto"}`}
        aria-hidden={open || undefined}
        inert={open || undefined}
      >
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
      </motion.div>
      {onSearch ? (
        <div className="relative h-11 w-11">
          <motion.div
            ref={capsule}
            role={open ? "search" : undefined}
            initial={false}
            animate={{ width: open ? grown : CIRCLE }}
            transition={grow}
            data-open={open || undefined}
            className={`thread-search pane-bubble pointer-events-auto absolute top-0 right-0 flex h-11 items-center overflow-hidden rounded-full ${open ? "" : "pane-bubble--interactive"}`}
          >
            <span className="pointer-events-none absolute top-0 left-0 flex h-[42px] w-[42px] items-center justify-center text-ink-muted">
              <Icon name="search" size={18} />
            </span>
            <AnimatePresence initial={false}>
              {open ? (
                <motion.div
                  key="field"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: reduced ? { duration: 0 } : { duration: FAST_S, ease: EASE, delay: GROW_S * 0.45 } }}
                  exit={{ opacity: 0, transition: reduced ? { duration: 0 } : { duration: FAST_S * 0.6, ease: EASE } }}
                  className="flex h-full min-w-0 flex-1 items-center gap-2 pr-1.5 pl-11"
                >
                  {searchField}
                </motion.div>
              ) : (
                <button
                  key="magnifier"
                  ref={magnifier}
                  type="button"
                  aria-label="Search this thread"
                  aria-expanded={false}
                  title="Search this thread (⌘F)"
                  onClick={onSearch}
                  className="absolute inset-0 cursor-pointer rounded-full"
                />
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      ) : null}
    </div>
  );
}

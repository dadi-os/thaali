import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { EASE, LEAVE_S } from "../../shared/motion";
import { Tooltip } from "../../shared/overlay/Tooltip";
import { Icon } from "../../shared/ui/Icon";
import type { AgentPresence, PresenceState, WorkBlock } from "../../types/hath";
import type { AgentTool } from "../agents/sessions";
import { ActivityChip } from "./ActivityChip";

/** Props of {@link ThreadFloat}. */
export type ThreadFloatProps = {
  /** The open agent's presence, for the chip. */
  state: PresenceState | undefined;
  /** Hath's presence for the open agent, for what the chip opens onto. */
  presence?: AgentPresence;
  /** The open agent's id. */
  agentId: string;
  /** The block the agent is working in now; null when it is not. The chip opens onto it. */
  block: WorkBlock | null;
  /** Ankur's own message sits directly above the block: it is its cause. */
  afterUser?: boolean;
  /** The open agent's browser tabs and terminals, most recently steered first; the chip stacks an icon for each. */
  tools?: AgentTool[];
  /** The newest message is more than a screen below and the reader scrolled there: the Newest button shows. */
  showsNewest: boolean;
  /** Scrolls to the newest message. */
  onNewest: () => void;
};

/** The Newest button's diameter, in px: the chip's height, so the two stay level. */
export const NEWEST_PX = 32;

/**
 * Whether Newest shows, as Khisso decides it: only after the reader scrolled the thread themselves (never on opening it, a
 * search or a quote jump), once the newest message is more than one screen (`viewport` px) below; once shown it stays until
 * it is under 0.9 of a screen, so it does not flicker at the edge.
 */
export function newestShows(shown: boolean, distance: number, viewport: number, readerScrolled: boolean): boolean {
  return readerScrolled && distance > viewport * (shown ? 0.9 : 1);
}

/**
 * What floats just above the thread's composer, as Khisso's ThreadFloat: the activity chip and the Newest button side by side
 * in one centred row, so they never overlap; neither changes the composer's height. The button is a plain round glass
 * circle with a down chevron that fades and scales in and out; only the button takes the pointer.
 */
export function ThreadFloat({ state, presence, agentId, block, afterUser, tools, showsNewest, onNewest }: ThreadFloatProps) {
  const reduced = useReducedMotion() ?? false;
  return (
    <div data-pill-column="" className="pointer-events-none mb-2 flex items-center justify-center gap-2 [container-type:inline-size]">
      <ActivityChip state={state} presence={presence} agentId={agentId} block={block} afterUser={afterUser} tools={tools} />
      <AnimatePresence initial={false}>
        {showsNewest ? (
          <motion.div
            key="newest"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={reduced ? { duration: 0 } : { duration: LEAVE_S, ease: EASE }}
            className="pointer-events-auto flex"
          >
            <Tooltip content="Newest">
              <button type="button" aria-label="Scroll to newest message" onClick={onNewest} className="newest-button ui-trans" style={{ width: NEWEST_PX, height: NEWEST_PX }}>
                <Icon name="chevron" size={16} style={{ transform: "rotate(90deg)" }} />
              </button>
            </Tooltip>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

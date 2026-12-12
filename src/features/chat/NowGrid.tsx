import { useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import type { AgentPresence } from "../../types/hath";
import { conversationActions, type SurfaceActionDeps } from "../../shared/components/Thread/actions";
import { useSize } from "../../shared/hooks/useSize";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { FADE, SPRING_REFLOW } from "../../shared/motion";
import { AgentAvatar } from "../../shared/ui/AgentAvatar";
import { AgentName } from "../../shared/ui/AgentName";
import { CalmLine } from "../../shared/ui/CalmLine";
import { ProcessingMark } from "./work/ProcessingMark";
import { NOW_CARD, NOW_GAP_PX, isLive, nowCardWidth, nowColumns, nowLine, nowWords } from "./now";

/** Props of {@link NowSection}. */
export type NowSectionProps = {
  /** The conversations of the agents Ankur has unread messages from, newest first. */
  tiles: Conversation[];
  presences: PresenceMap;
  unread: Record<string, number>;
  /** Each agent's icon key, by id. */
  icons: Record<string, string>;
  selectedAgentId: string | null;
  onOpen: (agentId: string) => void;
  /** Open an agent's details popover beside `anchor`. */
  onShowDetails: (agentId: string, anchor: DOMRect) => void;
  /** The rest of each tile's right-click menu. */
  actionsOf: (conversation: Conversation) => SurfaceActionDeps;
};

/**
 * The pinned group, at the top of the rail while Ankur has an unread message from at least one agent: a glass tile for each. The list
 * mounts it only then, inside AnimatePresence, so it opens from nothing and closes back to nothing on the reflow spring and
 * the list below glides with it; there is no empty state. Every agent is the same portrait card (one never spans the rail);
 * tiles spring in, out and to their new places as agents start, finish and are read, and the section's height follows on
 * the same spring. Reduced motion moves everything at once.
 */
export function NowSection(props: NowSectionProps) {
  const reduced = useReducedMotion() ?? false;
  const [inner, size] = useSize<HTMLDivElement>();
  const transition = reduced ? { duration: 0 } : SPRING_REFLOW;
  return (
    <motion.section
      aria-label="Unread"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: size.height === 0 ? "auto" : size.height, opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transition}
      className="flex-none overflow-hidden"
    >
      <div ref={inner} className="flex flex-col pb-2">
        <NowGrid {...props} />
      </div>
    </motion.section>
  );
}

/** The tiles in balanced rows, the short last row centred; one tile is in the tab order and the arrow keys, Home and End move between them. */
function NowGrid({ tiles, presences, unread, icons, selectedAgentId, onOpen, onShowDetails, actionsOf }: NowSectionProps) {
  const [box, size] = useSize<HTMLDivElement>();
  const columns = nowColumns(size.width - 12);
  const cardWidth = size.width === 0 ? NOW_CARD.width : nowCardWidth(size.width - 12);
  const [focusId, setFocusId] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const tabbable = tiles.some((t) => t.agent_id === focusId) ? focusId : (tiles[0]?.agent_id ?? null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tiles.findIndex((t) => t.agent_id === tabbable);
    const last = tiles.length - 1;
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    const to = event.key === "Home" ? 0 : event.key === "End" ? last : event.key in step ? Math.max(0, Math.min(last, at + step[event.key]!)) : null;
    if (to === null || at < 0) {
      return;
    }
    event.preventDefault();
    const id = tiles[to]!.agent_id;
    setFocusId(id);
    buttons.current.get(id)?.focus();
  };

  return (
    <div ref={box} role="group" aria-label="Agents with unread replies" className="relative flex flex-wrap justify-center px-1.5" style={{ gap: NOW_GAP_PX }} onKeyDown={onKeyDown}>
      <AnimatePresence mode="popLayout" initial={false}>
        {tiles.map((conv) => (
          <NowTile
            key={conv.agent_id}
            width={cardWidth}
            conversation={conv}
            presence={presences[conv.agent_id]}
            unread={unread[conv.agent_id] ?? 0}
            icon={icons[conv.agent_id]}
            selected={conv.agent_id === selectedAgentId}
            tabbable={conv.agent_id === tabbable}
            onFocus={() => setFocusId(conv.agent_id)}
            buttonRef={(el) => {
              if (el === null) {
                buttons.current.delete(conv.agent_id);
              } else {
                buttons.current.set(conv.agent_id, el);
              }
            }}
            onOpen={() => onOpen(conv.agent_id)}
            onShowDetails={(anchor) => onShowDetails(conv.agent_id, anchor)}
            actions={actionsOf(conv)}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

type NowTileProps = {
  /** The card's width: every card the same, sharing the row's spare room. */
  width: number;
  conversation: Conversation;
  presence: AgentPresence | undefined;
  unread: number;
  icon: string | undefined;
  selected: boolean;
  /** This tile is the grid's one stop in the tab order. */
  tabbable: boolean;
  onFocus: () => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onOpen: () => void;
  onShowDetails: (anchor: DOMRect) => void;
  actions: SurfaceActionDeps;
};

/**
 * One pinned agent: its glass orb, with the lane mark's flowing dots on the orb's shoulder while it works or waits; its full name,
 * wrapping and never cut; and one line in the name's size, muted: what Hath says it is doing or waits on, else N unread. No dots, badges, counts or rings: the line carries the state. The whole tile is the target;
 * right-click (or the context-menu key) opens its menu.
 */
function NowTile({ width, conversation, presence, unread, icon, selected, tabbable, onFocus, buttonRef, onOpen, onShowDetails, actions }: NowTileProps) {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const context = useContextActions(() =>
    conversationActions(conversation, { ...actions, onOpenThread: onOpen, onShowDetails: () => onShowDetails(ref.current!.getBoundingClientRect()) }),
  );
  const live = isLive(presence);
  return (
    <motion.div
      ref={ref}
      {...context}
      layout="position"
      initial={{ opacity: 0, scale: 0.5 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.5 }}
      transition={reduced ? { duration: 0 } : SPRING_REFLOW}
      className="flex"
      style={{ width, height: NOW_CARD.height }}
    >
      <button
        ref={buttonRef}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        aria-label={nowWords(conversation.agent_name, presence, unread)}
        aria-current={selected ? "true" : undefined}
        className="now-tile ui-trans ui-hover-fill"
        onClick={onOpen}
        onFocus={onFocus}
      >
        <span className="now-orb">
          <AgentAvatar icon={icon} size={NOW_CARD.orb} />
          <AnimatePresence initial={false}>
            {live ? (
              <motion.span key="mark" {...FADE} className={`now-mark work-pill work-pill--${presence?.state === "waiting" ? "waiting" : "working"}`}>
                <ProcessingMark />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </span>
        <span className="flex w-full min-w-0 flex-col">
          <AgentName name={conversation.agent_name} selectable={false} className="line-clamp-2 text-center text-[13px] leading-[17px] font-semibold tracking-[-0.005em]" />
          <CalmLine text={nowLine(presence, unread)} height={17} className="relative w-full text-center text-[13px] leading-[17px] text-ink-muted" />
        </span>
      </button>
    </motion.div>
  );
}

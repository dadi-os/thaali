import { useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import type { AgentPresence } from "../../types/hath";
import { conversationActions, type SurfaceActionDeps } from "../../shared/components/Thread/actions";
import { useSize } from "../../shared/hooks/useSize";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { BREATH_S, FADE, SPRING_REFLOW } from "../../shared/motion";
import { AgentAvatar } from "../../shared/ui/AgentAvatar";
import { AgentName } from "../../shared/ui/AgentName";
import { CalmLine } from "../../shared/ui/CalmLine";
import { ProcessingMark } from "./ActivityChip";
import { NOW_GAP_PX, nowLine, nowPlan, nowWords, type NowPlan } from "./now";

/** Props of {@link NowSection}. */
export type NowSectionProps = {
  /** The conversations of the agents that work, wait or hold unread replies, in Now's order. */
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
 * Now, at the top of the rail: a glass tile for each agent that works, waits or holds unread replies, or All quiet when none
 * does. Few agents get large orbs and many smaller ones in more columns; tiles spring in, out and to their new places as
 * agents start, finish and are read, and the section's height follows on the same spring so the list below glides too.
 * Reduced motion moves everything at once.
 */
export function NowSection(props: NowSectionProps) {
  const reduced = useReducedMotion() ?? false;
  const [inner, size] = useSize<HTMLDivElement>();
  return (
    <section aria-label="Now" className="flex flex-col">
      <span className="ui-label px-3 pt-1 pb-1.5">Now</span>
      <motion.div initial={false} animate={{ height: size.height === 0 ? "auto" : size.height }} transition={reduced ? { duration: 0 } : SPRING_REFLOW} className="overflow-hidden">
        <div ref={inner} className="pb-2">
          <AnimatePresence mode="wait" initial={false}>
            {props.tiles.length === 0 ? <NowQuiet key="quiet" /> : <NowGrid key="grid" {...props} />}
          </AnimatePresence>
        </div>
      </motion.div>
    </section>
  );
}

/** The tiles in balanced rows, the short last row centred; one tile is in the tab order and the arrow keys, Home and End move between them. */
function NowGrid({ tiles, presences, unread, icons, selectedAgentId, onOpen, onShowDetails, actionsOf }: NowSectionProps) {
  const [box, size] = useSize<HTMLDivElement>();
  const plan = nowPlan(tiles.length, size.width);
  const [focusId, setFocusId] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const tabbable = tiles.some((t) => t.agent_id === focusId) ? focusId : (tiles[0]?.agent_id ?? null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tiles.findIndex((t) => t.agent_id === tabbable);
    const last = tiles.length - 1;
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -plan.columns, ArrowDown: plan.columns };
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
    <motion.div {...FADE} ref={box} role="group" aria-label="Agents working, waiting or with unread replies" className="relative flex flex-wrap justify-center px-1.5" style={{ gap: NOW_GAP_PX }} onKeyDown={onKeyDown}>
      <AnimatePresence mode="popLayout" initial={false}>
        {tiles.map((conv) => (
          <NowTile
            key={conv.agent_id}
            conversation={conv}
            presence={presences[conv.agent_id]}
            unread={unread[conv.agent_id] ?? 0}
            icon={icons[conv.agent_id]}
            plan={plan}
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
    </motion.div>
  );
}

type NowTileProps = {
  conversation: Conversation;
  presence: AgentPresence | undefined;
  unread: number;
  icon: string | undefined;
  plan: NowPlan;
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
 * One live agent: its glass orb, with the lane mark's flowing dots on the orb's shoulder while it works; its full name,
 * wrapping and never cut; and one line in the name's size, muted: what Hath says it is doing, Waiting, or N unread. No dots, badges, counts or rings: the line carries the state. The whole tile is the target;
 * right-click (or the context-menu key) opens its menu.
 */
function NowTile({ conversation, presence, unread, icon, plan, selected, tabbable, onFocus, buttonRef, onOpen, onShowDetails, actions }: NowTileProps) {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const context = useContextActions(() =>
    conversationActions(conversation, { ...actions, onOpenThread: onOpen, onShowDetails: () => onShowDetails(ref.current!.getBoundingClientRect()) }),
  );
  const working = presence?.state === "working";
  const text = plan.text === 14 ? "text-[14px] leading-[19px]" : "text-[13px] leading-[17px]";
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
      style={{ width: `calc((100% - ${NOW_GAP_PX * (plan.columns - 1)}px) / ${plan.columns})` }}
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
          <AgentAvatar icon={icon} size={plan.side} />
          <AnimatePresence initial={false}>
            {working ? (
              <motion.span key="mark" {...FADE} className="now-mark activity-chip" style={{ scale: plan.side < 48 ? 0.8 : 1 }}>
                <ProcessingMark />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </span>
        <span className="flex w-full min-w-0 flex-col">
          <AgentName name={conversation.agent_name} selectable={false} className={`text-center font-semibold tracking-[-0.005em] ${text}`} />
          <CalmLine text={nowLine(presence, unread)} height={plan.text === 14 ? 19 : 17} className={`relative w-full text-center text-ink-muted ${text}`} />
        </span>
      </button>
    </motion.div>
  );
}

/** Now with nobody in it: Dadi's દ in the glass orb, breathing slowly (still under reduced motion) and two words that say so. A designed state, not an absence. */
function NowQuiet() {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div {...FADE} role="status" className="flex flex-col items-center gap-2 px-3 pt-2 pb-1 text-center">
      <motion.span
        className="relative flex"
        animate={reduced ? undefined : { scale: [1, 1.04, 1] }}
        transition={reduced ? undefined : { duration: BREATH_S * 2, ease: "easeInOut", repeat: Infinity }}
      >
        <AgentAvatar icon={undefined} size={44} />
        <span aria-hidden className="rail-mark-dadi absolute inset-0 flex items-center justify-center text-[22px] text-sage-text">
          દ
        </span>
      </motion.span>
      <span className="flex flex-col">
        <span className="text-[14px] leading-[19px] font-semibold">All quiet</span>
        <span className="text-[14px] leading-[19px] text-ink-muted">Nobody is working or waiting</span>
      </span>
    </motion.div>
  );
}

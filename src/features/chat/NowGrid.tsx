import { useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Conversation } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import type { AgentPresence } from "../../types/hath";
import { conversationActions, type SurfaceActionDeps } from "../../shared/components/Thread/actions";
import { useSize } from "../../shared/hooks/useSize";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { SPRING_REFLOW } from "../../shared/motion";
import { AgentName } from "../../shared/ui/AgentName";
import { NameStatus } from "./work/NameStatus";
import { nowWords, statusLine, unreadLabel } from "./now";

/** Props of {@link NowSection}. */
export type NowSectionProps = {
  /** The conversations of the agents Ankur has unread messages from, newest first. */
  tiles: Conversation[];
  presences: PresenceMap;
  unread: Record<string, number>;
  selectedAgentId: string | null;
  onOpen: (agentId: string) => void;
  /** Open an agent's details popover beside `anchor`. */
  onShowDetails: (agentId: string, anchor: DOMRect) => void;
  /** The rest of each row's right-click menu. */
  actionsOf: (conversation: Conversation) => SurfaceActionDeps;
  /** The agents a stop is being carried out on. */
  halting?: ReadonlySet<string>;
};

/**
 * The pinned group, at the top of the rail while Ankur has an unread message from at least one agent: a row for each, the agent's
 * name (its status in a slot before it while it works or waits) and a bubble with its unread count on the right edge. The list
 * mounts it only then, inside AnimatePresence, so it opens from nothing and closes back to nothing on the reflow spring and
 * the list below glides with it; there is no empty state. Rows open, close and move on the same spring as the rows below, and
 * the section's height follows. Reduced motion moves everything at once.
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
        <NowList {...props} />
      </div>
    </motion.section>
  );
}

/** The rows in a column; one is in the tab order and the arrow keys, Home and End move between them. */
function NowList({ tiles, presences, unread, selectedAgentId, onOpen, onShowDetails, actionsOf, halting }: NowSectionProps) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const tabbable = tiles.some((t) => t.agent_id === focusId) ? focusId : (tiles[0]?.agent_id ?? null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = tiles.findIndex((t) => t.agent_id === tabbable);
    const last = tiles.length - 1;
    const step: Record<string, number> = { ArrowUp: -1, ArrowDown: 1 };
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
    <div role="group" aria-label="Agents with unread replies" className="flex flex-col" onKeyDown={onKeyDown}>
      <AnimatePresence initial={false}>
        {tiles.map((conv) => (
          <NowRow
            key={conv.agent_id}
            conversation={conv}
            presence={presences[conv.agent_id]}
            halting={halting?.has(conv.agent_id) === true}
            unread={unread[conv.agent_id] ?? 0}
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

type NowRowProps = {
  conversation: Conversation;
  presence: AgentPresence | undefined;
  halting: boolean;
  unread: number;
  selected: boolean;
  /** This row is the list's one stop in the tab order. */
  tabbable: boolean;
  onFocus: () => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onOpen: () => void;
  onShowDetails: (anchor: DOMRect) => void;
  actions: SurfaceActionDeps;
};

/**
 * One pinned agent: its full name, wrapping and never cut, with the status mark in a slot before it while it works or waits, and
 * the unread count in a bubble on the right edge. What it is doing is in the tooltip, and the screen reader hears name, status and
 * count. The whole row is the target; right-click (or the context-menu key) opens its menu.
 */
function NowRow({ conversation, presence, halting, unread, selected, tabbable, onFocus, buttonRef, onOpen, onShowDetails, actions }: NowRowProps) {
  const reduced = useReducedMotion() ?? false;
  const ref = useRef<HTMLDivElement>(null);
  const context = useContextActions(() =>
    conversationActions(conversation, { ...actions, onOpenThread: onOpen, onShowDetails: () => onShowDetails(ref.current!.getBoundingClientRect()) }),
  );
  return (
    <motion.div
      ref={ref}
      {...context}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={reduced ? { duration: 0 } : SPRING_REFLOW}
      className="flex-none overflow-hidden pb-0.5"
    >
      <button
        ref={buttonRef}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        title={statusLine(presence) ?? undefined}
        aria-label={nowWords(conversation.agent_name, presence, unread)}
        aria-current={selected ? "true" : undefined}
        className="now-tile ui-trans ui-hover-fill"
        onClick={onOpen}
        onFocus={onFocus}
      >
        <NameStatus presence={presence} className="flex-1">
          <AgentName name={conversation.agent_name} selectable={false} className="flex-1 text-[14px] leading-[19px] font-semibold tracking-[-0.005em]" />
        </NameStatus>
        {halting ? <span className="flex-none text-[12px] text-ink-muted">Stopping…</span> : null}
        <span data-unread-bubble aria-hidden="true" className="flex h-5 min-w-5 flex-none items-center justify-center rounded-full bg-sage-deep px-1.5 text-[12px] leading-none font-semibold text-bone tabular-nums">
          {unreadLabel(unread)}
        </span>
      </button>
    </motion.div>
  );
}

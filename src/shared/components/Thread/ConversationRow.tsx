import { useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Conversation } from "../../../contexts/chat";
import type { AgentPresence } from "../../../types/hath";
import { nowWords, statusLine, unreadLabel } from "../../../features/chat/now";
import { FAST_S, SPRING } from "../../motion";
import { NameStatus } from "../../../features/chat/work/NameStatus";
import { useContextActions } from "../../interaction/contextMenu";
import type { ToolsInUse } from "../../../features/agents/sessions";
import { ToolGlyphs } from "./ToolGlyphs";
import { AgentName } from "../../ui/AgentName";
import { Clamp, Truncate } from "../../ui/Truncate";
import { conversationActions, type SurfaceActionDeps } from "./actions";
import { formatRailTime, plainPreview } from "./format";

/** Props of {@link ConversationRow}. */
export type ConversationRowProps = {
  conversation: Conversation;
  /** What Hath says the agent is doing: while it works or waits the row shows the status beside its name and the activity in place of the last message. */
  presence?: AgentPresence;
  /** The tools the agent is using now: a muted icon for each after its name. */
  tools?: ToolsInUse;
  /** A stop is being carried out: the row says so in place of its message. */
  halting?: boolean;
  /** Messages from the agent Ankur has not read; above zero the row reads heavier, its preview in full ink, and a bubble stands where the time would. */
  unread?: number;
  selected: boolean;
  /** Show two lines of the last message instead of one. */
  wide: boolean;
  /** Reference instant in ms since epoch for the time on the right. */
  now: number;
  onOpen: () => void;
  /** Open the agent's details popover beside the row. */
  onShowDetails: (anchor: DOMRect) => void;
  /** The rest of what the right-click menu needs. */
  actions: SurfaceActionDeps;
};

/**
 * One conversation: the agent's full name (the status of one that works or waits in a slot before it), when it last spoke and the last message, the name and the
 * message in one text size, told apart by weight and colour. An agent that works or waits shows what it is doing, or what it waits on, in place of the
 * message; its unread replies are the pinned group's (a pinned agent is a pinned row, never one of these). It is a plain
 * element, never a layout-tracked one, so a long list scrolls and paints without waiting on the animation engine; right-click
 * offers the conversation's actions. It is a drop target (`agent:<id>`): a link carried onto it lands in that agent's draft.
 */
export function ConversationRow({ conversation, presence, tools, halting = false, unread = 0, selected, wide, now, onOpen, onShowDetails, actions }: ConversationRowProps) {
  const preview = halting ? "Stopping…" : (statusLine(presence) ?? (conversation.from_user ? "You: " : "") + plainPreview(conversation.last_message));
  const ref = useRef<HTMLDivElement>(null);
  const context = useContextActions(() => conversationActions(conversation, { ...actions, onShowDetails: () => onShowDetails(ref.current!.getBoundingClientRect()) }));
  const reduced = useReducedMotion() ?? false;
  const isUnread = unread > 0;
  const time = formatRailTime(conversation.last_at, now);
  const previewColor = isUnread ? "var(--ink)" : "var(--ink-muted)";
  return (
    <div ref={ref} {...context}>
      <button
        type="button"
        className="rail-row ui-trans ui-hover-fill"
        data-drop={`agent:${conversation.agent_id}`}
        data-unread={isUnread ? "" : undefined}
        title={isUnread ? `${time}` : undefined}
        aria-label={isUnread ? `${nowWords(conversation.agent_name, presence, unread)}, ${preview}` : undefined}
        aria-current={selected ? "true" : undefined}
        onClick={onOpen}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <div className="flex items-start gap-2">
            <NameStatus presence={presence} className="flex-1">
              <AgentName name={conversation.agent_name} selectable={false} className={`truncate text-[14px] leading-[19px] tracking-[-0.005em] ${isUnread ? "font-semibold" : "font-medium"}`} />
              {tools === undefined ? null : <ToolGlyphs tools={tools} size={12} className="ml-1.5 h-[19px] text-ink-faint" />}
            </NameStatus>
            <span className="relative flex h-[19px] flex-none items-center justify-end">
              <AnimatePresence initial={false} mode="popLayout">
                {isUnread ? (
                  <motion.span
                    key="bubble"
                    data-unread-bubble
                    aria-hidden="true"
                    initial={reduced ? false : { scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={reduced ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
                    transition={reduced ? { duration: 0 } : SPRING}
                    className="flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-sage-deep px-1.5 text-[11.5px] leading-none font-semibold text-bone tabular-nums"
                  >
                    {unreadLabel(unread)}
                  </motion.span>
                ) : (
                  <motion.span key="time" initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : FAST_S }} className="text-[12px] leading-[19px] whitespace-nowrap text-ink-muted">
                    {time}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </div>
          {wide ? (
            <Clamp text={preview} lines={2} style={{ minWidth: 0, fontSize: 14, lineHeight: "19px", color: previewColor }} />
          ) : (
            <Truncate text={preview} className={`min-w-0 text-[14px] leading-[19px] ${isUnread ? "text-ink" : "text-ink-muted"}`} />
          )}
        </div>
      </button>
    </div>
  );
}

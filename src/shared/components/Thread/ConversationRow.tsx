import { AnimatePresence, motion } from "motion/react";
import type { Conversation } from "../../../contexts/chat";
import { useContextActions } from "../../interaction/contextMenu";
import { FADE } from "../../motion";
import { AgentAvatar } from "../../ui/AgentAvatar";
import { AgentName } from "../../ui/AgentName";
import { CalmLine } from "../../ui/CalmLine";
import { Clamp, Truncate } from "../../ui/Truncate";
import { conversationActions, type ConversationActionDeps } from "./actions";
import { formatRailTime, plainPreview } from "./format";

/** Props of {@link ConversationRow}. */
export type ConversationRowProps = {
  conversation: Conversation;
  /** Messages to you this conversation holds unread. */
  unread: number;
  /** The agent's loop is running: a pulsing dot opens the row. */
  working: boolean;
  /** The agent's icon key; null for an agent that has none yet. */
  /** The agent's icon key; undefined while the agent list has not reached this conversation. */
  icon: string | undefined;
  /** What the working agent is doing or thinking, as one quiet line over the preview; null when it does not work. The row never changes height for it. */
  quiet: string | null;
  selected: boolean;
  /** Show two lines of the last message instead of one. */
  wide: boolean;
  /** Reference instant in ms since epoch for the time on the right. */
  now: number;
  onOpen: () => void;
  /** Open the agent in the Hath page, for the right-click menu. */
  onOpenInHath: ConversationActionDeps["onOpenInHath"];
};

/**
 * One conversation: the agent's avatar, its full name, when it last spoke, the last message and the unread count. While the agent works, one quiet line of what it is doing fades in over the preview and the row keeps its height. It is a plain
 * element, never a layout-tracked one, so a long list scrolls and paints without waiting on the animation engine; right-click
 * offers open thread, open in Hath and mark read.
 */
export function ConversationRow({ conversation, unread, working, icon, quiet, selected, wide, now, onOpen, onOpenInHath }: ConversationRowProps) {
  const preview = (conversation.from_user ? "You: " : "") + plainPreview(conversation.last_message);
  const context = useContextActions(() => conversationActions(conversation, { unread, onOpenThread: onOpen, onOpenInHath }));
  return (
    <div {...context}>
      <button type="button" className="rail-row ui-trans ui-hover-fill" aria-current={selected ? "true" : undefined} onClick={onOpen}>
        <div className="flex items-center gap-3">
          <AgentAvatar name={conversation.agent_name} icon={icon} size={32} />
          <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <div className="flex items-start gap-2">
              <AnimatePresence initial={false}>{working ? <motion.span key="working" {...FADE} className="rail-dot mt-[7px]" /> : null}</AnimatePresence>
              <AgentName name={conversation.agent_name} selectable={false} className="flex-1 text-[15px] leading-snug font-semibold tracking-[-0.005em]" />
              <span className="flex-none pt-0.5 text-[12px] whitespace-nowrap text-ink-muted">{formatRailTime(conversation.last_at, now)}</span>
            </div>
            <div className={`flex gap-2 ${wide ? "items-start" : "items-center"}`}>
              <div className="relative min-w-0 flex-1">
                <div className="ui-trans" style={{ opacity: quiet === null ? 1 : 0 }}>
                  {wide ? (
                    <Clamp text={preview} lines={2} style={{ minWidth: 0, fontSize: 14, lineHeight: "19px", color: "var(--ink-muted)" }} />
                  ) : (
                    <Truncate text={preview} className="min-w-0 text-[14px] text-ink-muted" />
                  )}
                </div>
                <CalmLine text={quiet} height={19} className="pointer-events-none absolute inset-x-0 top-0 text-[14px] text-sage-text" />
              </div>
              <AnimatePresence initial={false}>
                {unread > 0 ? (
                  <motion.span key="unread" {...FADE} aria-label={`${unread} unread`} className="rail-badge">
                    {unread}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}

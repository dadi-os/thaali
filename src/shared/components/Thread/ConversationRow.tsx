import { useRef } from "react";
import type { Conversation } from "../../../contexts/chat";
import type { AgentPresence } from "../../../types/hath";
import { statusLine } from "../../../features/chat/now";
import { NameStatus } from "../../../features/chat/work/NameStatus";
import { useContextActions } from "../../interaction/contextMenu";
import { AgentName } from "../../ui/AgentName";
import { Clamp, Truncate } from "../../ui/Truncate";
import { conversationActions, type SurfaceActionDeps } from "./actions";
import { formatRailTime, plainPreview } from "./format";

/** Props of {@link ConversationRow}. */
export type ConversationRowProps = {
  conversation: Conversation;
  /** What Hath says the agent is doing: while it works or waits the row shows the status beside its name and the activity in place of the last message. */
  presence?: AgentPresence;
  /** A stop is being carried out: the row says so in place of its message. */
  halting?: boolean;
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
 * offers the conversation's actions.
 */
export function ConversationRow({ conversation, presence, halting = false, selected, wide, now, onOpen, onShowDetails, actions }: ConversationRowProps) {
  const preview = halting ? "Stopping…" : (statusLine(presence) ?? (conversation.from_user ? "You: " : "") + plainPreview(conversation.last_message));
  const ref = useRef<HTMLDivElement>(null);
  const context = useContextActions(() => conversationActions(conversation, { ...actions, onOpenThread: onOpen, onShowDetails: () => onShowDetails(ref.current!.getBoundingClientRect()) }));
  return (
    <div ref={ref} {...context}>
      <button type="button" className="rail-row ui-trans ui-hover-fill" aria-current={selected ? "true" : undefined} onClick={onOpen}>
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <div className="flex items-start gap-2">
            <NameStatus presence={presence} className="flex-1">
              <AgentName name={conversation.agent_name} selectable={false} className="flex-1 text-[14px] leading-[19px] font-semibold tracking-[-0.005em]" />
            </NameStatus>
            <span className="flex-none text-[12px] leading-[19px] whitespace-nowrap text-ink-muted">{formatRailTime(conversation.last_at, now)}</span>
          </div>
          {wide ? (
            <Clamp text={preview} lines={2} style={{ minWidth: 0, fontSize: 14, lineHeight: "19px", color: "var(--ink-muted)" }} />
          ) : (
            <Truncate text={preview} className="min-w-0 text-[14px] leading-[19px] text-ink-muted" />
          )}
        </div>
      </button>
    </div>
  );
}

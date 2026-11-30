import { memo, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { IconButton } from "../../ui/Button";
import { RISE } from "../../motion";
import { useContextActions } from "../../interaction/contextMenu";
import { formatAbsolute } from "../../lib/ux/time";
import { BOX_SCHEME } from "../../lib/content/boxLink";
import { messageKey, type ChatMessage } from "../../../contexts/chat";
import { MarkdownBody } from "../Markdown";
import { messageActions } from "./actions";
import { formatMessageTime } from "./format";
import { QuoteBlock } from "./Quote";
import { parseReply } from "./replyQuote";

/** Props of {@link MessageBubble}. */
export type MessageBubbleProps = {
  /** Message to render (user or agent). */
  message: ChatMessage;
  /**
   * Row appeared after this thread view opened.
   * Only these enter with motion; reopening a thread is static.
   */
  live?: boolean;
  /** Retry a failed user send. */
  onRetry?: () => void;
  /** Remove a failed user message. */
  onCancel?: () => void;
  /** Scroll to the message this one's quote came from; absent when that message is not loaded. */
  onJumpToQuote?: () => void;
  /**
   * Where the message sits against the one before it: an agent message after an agent message opens with its time on a
   * fading line (`separated`), and two quick agent one-liners sit closer (`tight`). Left out, the message is first.
   */
  rhythm?: { separated: boolean; tight: boolean };
};

/** The row every message sits in: it rises in when it arrives live, fades out when it leaves, and right-click offers the message's actions, including Reply. */
function MessageRow({ message, live, dim = false, tight = false, className, children }: { message: ChatMessage; live: boolean; dim?: boolean; tight?: boolean; className: string; children: ReactNode }) {
  const context = useContextActions(() => messageActions(message));
  return (
    <motion.div
      {...RISE}
      {...context}
      data-message-key={messageKey(message)}
      data-tight={tight ? "" : undefined}
      initial={live ? RISE.initial : false}
      animate={{ ...RISE.animate, opacity: dim ? 0.7 : 1 }}
      className={`thread-row ${className}`}
    >
      {children}
    </motion.div>
  );
}

/** Single chat row: quiet user pill with its time under it, or agent markdown opened by its time; a reply opens with the quote of the message it answers. Copying is the right-click menu's (Copy text, Copy as Markdown) or a selection's. */
export function MessageBubble({ message, live = false, onRetry, onCancel, onJumpToQuote, rhythm = { separated: false, tight: false } }: MessageBubbleProps) {
  if (message.from_user) {
    return <UserBubble message={message} live={live} onRetry={onRetry} onCancel={onCancel} onJumpToQuote={onJumpToQuote} />;
  }
  return <AgentBubble message={message} live={live} onJumpToQuote={onJumpToQuote} separated={rhythm.separated} tight={rhythm.tight} />;
}

type MessageMetaProps = {
  /** The message the line describes. */
  message: ChatMessage;
};

/** Quiet line under a bubble: when it was sent (the full date on hover). */
function MessageMeta({ message }: MessageMetaProps) {
  return (
    <div className="flex flex-row-reverse items-center gap-0.5 px-1 text-[12px] text-ink-muted">
      <time dateTime={message.at} title={formatAbsolute(message.at)}>
        {formatMessageTime(message.at)}
      </time>
    </div>
  );
}

/** What a failed send offers, each button appearing and leaving with the state. */
function SendControls({ failed, onRetry, onCancel }: { failed: boolean; onRetry?: () => void; onCancel?: () => void }) {
  return (
    <AnimatePresence initial={false}>
      {failed && onRetry ? (
        <motion.span key="retry" {...RISE} className="flex shrink-0 text-error">
          <IconButton icon="retry" label="Retry send" onClick={onRetry} />
        </motion.span>
      ) : null}
      {failed && onCancel ? (
        <motion.span key="remove" {...RISE} className="flex shrink-0 text-ink-ghost">
          <IconButton icon="close" label="Remove message" onClick={onCancel} />
        </motion.span>
      ) : null}
    </AnimatePresence>
  );
}

/**
 * Right-aligned user pill with optional retry / remove for failed sends. The
 * buttons line up with the bubble only, so the error and time lines under them
 * do not pull them down.
 */
function UserBubble({ message, live, onRetry, onCancel, onJumpToQuote }: { message: ChatMessage; live: boolean; onRetry?: () => void; onCancel?: () => void; onJumpToQuote?: () => void }) {
  const failed = Boolean(message.failed);
  const { files, quote, body } = parseReply(message.content);
  return (
    <MessageRow message={message} live={live} dim={Boolean(message.pending) && !failed} className="flex justify-end">
      <div className="flex max-w-[min(92%,34rem)] min-w-0 flex-col items-end gap-1">
        <div className="flex max-w-full min-w-0 items-center gap-1.5">
          <SendControls failed={failed} onRetry={onRetry} onCancel={onCancel} />
          <div className="flex min-w-0 flex-col items-end gap-1">
            {message.content ? (
              <div
                data-selectable
                className={`rounded-[20px] px-3.5 py-2.5 text-[15px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] ${
                  failed ? "border border-error-line bg-error-fill text-ink" : "bg-sage-active text-ink"
                }`}
              >
                {files === "" ? null : <MarkdownBody content={files} compact />}
                {quote === null ? null : <QuoteBlock text={quote} onJump={onJumpToQuote} />}
                {/* The words in their own span: a bare text node after the block quote sits in an anonymous block, where WebKit paints no search highlight. */}
                {body.includes(`](${BOX_SCHEME}`) ? <MarkdownBody content={body} compact /> : <span>{body}</span>}
              </div>
            ) : null}
          </div>
        </div>
        <AnimatePresence initial={false}>
          {message.sendError ? (
            <motion.p key="error" {...RISE} data-selectable className="px-1 text-[12px] leading-snug text-error">
              {message.sendError}
            </motion.p>
          ) : null}
        </AnimatePresence>
        <MessageMeta message={message} />
      </div>
    </MessageRow>
  );
}

/**
 * Left-aligned agent row: its time opens it, then the reply as rendered Markdown from the first frame; no name (the thread is
 * one agent's) and no time under it. After another agent message the time sits on a line fading to the right, midway between
 * the two: the gap above the time row equals the gap below it (`--thread-gap`, `--thread-gap-tight` for a quick burst of
 * one-liners), so the thread keeps one even rhythm.
 */
function AgentBubble({ message, live, onJumpToQuote, separated, tight }: { message: ChatMessage; live: boolean; onJumpToQuote?: () => void; separated: boolean; tight: boolean }) {
  const { files, quote, body } = parseReply(message.content);
  return (
    <MessageRow message={message} live={live} tight={tight} className="flex max-w-[min(96%,40rem)] flex-col text-[15px] leading-[1.65] text-ink [overflow-anchor:none]">
      <time dateTime={message.at} title={formatAbsolute(message.at)} className="thread-time" data-line={separated ? "" : undefined}>
        {formatMessageTime(message.at)}
      </time>
      <div data-selectable className="thread-agent-text">
        {files === "" ? null : <MarkdownBody content={files} />}
        {quote === null ? null : <QuoteBlock text={quote} onJump={onJumpToQuote} />}
        <SettledMarkdown content={body} />
      </div>
    </MessageRow>
  );
}

const SettledMarkdown = memo(function SettledMarkdown({ content }: { content: string }) {
  return <MarkdownBody content={content} />;
});

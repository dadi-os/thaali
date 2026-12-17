import { useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FADE } from "../../../shared/motion";
import type { AgentRecord } from "../../../types/hath";
import { messageKey, type ChatMessage } from "../../../contexts/chat";
import { trackIncoming } from "../incoming";
import { ScrollEdge } from "../../../shared/ui/ScrollEdge";
import { MessageBubble } from "../../../shared/components/Thread/Message";
import { parseReply, quotes } from "../../../shared/components/Thread/replyQuote";
import { ThreadEmpty } from "./ThreadEmpty";
import { ThreadSkeleton } from "./ThreadSkeleton";
import { rhythmOf } from "./rhythm";
import { inFlight } from "../work/flight";
import { FAILURE_TINT, isFailureWake, wakeHeader, wakeOf } from "../work/wake";
import { WorkButton } from "../work/WorkButton";
import { blocksOf, isPartial, oldestSeq } from "../work/history";
import { threadItems } from "../work/thread";
import type { ThreadHistory } from "../work/useThread";
import { distanceFromBottom, FOLLOW_PX, followBehavior, revealBy } from "./follow";

export interface ThreadViewProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  onDismissKeyboard: () => void;
  /** Measured space under the floating composer, so the last line clears it. */
  composerPad: number;
  /** Space kept clear at the top for the floating header, which messages scroll under. */
  headerPad: number;
  messages: ChatMessage[];
  onRetry: (msg: ChatMessage) => void;
  onDismiss: (seq: number) => void;
  /** Display name of the open agent, for the empty state. */
  agentName: string;
  /** Open agent's record: its icon and spawn time in the empty state. */
  agent: AgentRecord;
  /**
   * History fetch outcome for this thread: null while loading, then either
   * settled (`error` null) or failed with the server message.
   */
  load: { error: string | null } | null;
  /** The pane has finished sliding in: until then a skeleton stands in for the messages, so drawing them never competes with the slide. */
  ready: boolean;
  /** Fill the composer with an empty-state starter prompt. */
  onSuggest: (text: string) => void;
  /** True while the reader is at the bottom: the pane follows what grows there (a running block), and nothing moves otherwise. */
  stickRef: RefObject<boolean>;
  /** The agent's thread as Hath serves it (`useThread`): the pages held, with each finished work block drawn after the message it follows, and "View more" at the top while an older page exists. */
  work: ThreadHistory;
  /** The block the live status pill carries now (running, or the one a waiting agent ended with): the thread draws it only once the pill lets it go. */
  liveBlockId: string | null;
}

/** Room the scroll-edge effect takes beyond the floating elements, so text dissolves before it reaches them. */
const EDGE_REACH_PX = 44;
/** How far each blur strip reaches past the floating header or composer: the scroll range keeps the first and last element clear of it. */
const STRIP_REACH_PX = EDGE_REACH_PX - 16;

/** The key of the newest message before `index` that `quote` was taken from, or null when it is not loaded. */
function quotedKey(messages: ChatMessage[], index: number, quote: string): string | null {
  for (let i = index - 1; i >= 0; i--) {
    if (quotes(quote, messages[i]!.content)) {
      return messageKey(messages[i]!);
    }
  }
  return null;
}

/** Scrolls the message with this key to the middle of the pane and washes it briefly. */
function flashMessage(pane: HTMLElement | null, key: string): void {
  const row = pane?.querySelector<HTMLElement>(`[data-message-key="${CSS.escape(key)}"]`);
  if (!row) {
    return;
  }
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.classList.remove("message-flash");
  void row.offsetWidth;
  row.classList.add("message-flash");
  row.addEventListener("animationend", () => row.classList.remove("message-flash"), { once: true });
}

/** A message right after a work button: the button stands between them, so no fading line and the even gap. */
const AFTER_WORK = { separated: false, tight: false };

/** How long a row the reader opened or closed holds its place: its open or close, with room to spare; then what it opened is brought into view if it ends below the fold. */
const TOGGLE_HOLD_MS = 620;

/** Whether the reader asked for less motion. */
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Open thread scroll pane: the agent's history as Hath serves it (docs/thread-api.md): its messages with Ankur, and after each
 * the "Worked for" pill of what the agent did before the next one, inset and opening in place. Older history is read with
 * "View more" at the top. The composer's status pill carries what the agent is doing now, until it stops.
 */
export function ThreadView({
  scrollRef,
  onScroll,
  onDismissKeyboard,
  composerPad,
  headerPad,
  messages,
  onRetry,
  onDismiss,
  agentName,
  agent,
  load,
  ready,
  onSuggest,
  work,
  liveBlockId,
  stickRef,
}: ThreadViewProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const toggledRef = useRef<{ row: Element; top: number; until: number } | null>(null);
  // The thread's growth follows the rules in `follow.ts`: while the reader is at the bottom, anything that grows (a message, a
  // live thought, a tool call) keeps the newest in view, one scroll per frame; scrolled up, nothing moves under them. A row the
  // reader opens or closes stays where it was while it moves, even at the bottom; then, opened, it is brought into view if it
  // ends below the fold, and the pane follows the bottom afterwards only if it ends there.
  useEffect(() => {
    const pane = scrollRef.current;
    const list = listRef.current;
    if (pane === null || list === null) {
      return undefined;
    }
    let frame = 0;
    const follow = () => {
      frame = 0;
      const distance = distanceFromBottom(pane);
      if (distance >= 1) {
        pane.scrollTo({ top: pane.scrollHeight, behavior: followBehavior(distance, pane.clientHeight, reducedMotion()) });
      }
    };
    const observer = new ResizeObserver(() => {
      const toggled = toggledRef.current;
      if (toggled !== null && performance.now() < toggled.until && toggled.row.isConnected) {
        pane.scrollTop += toggled.row.getBoundingClientRect().top - toggled.top;
        stickRef.current = distanceFromBottom(pane) <= FOLLOW_PX;
        return;
      }
      toggledRef.current = null;
      if (stickRef.current && frame === 0) {
        frame = requestAnimationFrame(follow);
      }
    });
    observer.observe(list);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scrollRef, stickRef]);
  /** Brings a row the reader opened into view once it has opened, if what it opened ends below the fold. */
  const reveal = (row: Element) => {
    const pane = scrollRef.current;
    if (pane === null || !row.isConnected) {
      return;
    }
    const box = pane.getBoundingClientRect();
    const block = row.getBoundingClientRect();
    const by = revealBy({ blockTop: block.top, blockBottom: block.bottom, visibleTop: box.top + headerPad + 8, visibleBottom: box.bottom - composerPad - STRIP_REACH_PX });
    if (by > 0) {
      pane.scrollBy({ top: by, behavior: reducedMotion() ? "auto" : "smooth" });
    }
  };
  const knownRef = useRef<Set<string>>(new Set());
  const liveRef = useRef<Set<string>>(new Set());
  const seededRef = useRef(false);
  trackIncoming(
    knownRef.current,
    liveRef.current,
    messages,
    !seededRef.current,
  );
  seededRef.current = true;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [scrollRef, ready]);

  // The messages drawn are those of the pages held (a read that lost track of older pages leaves their messages in the store, undrawn),
  // and every finished block of those pages; the running block is the status pill's until it stops.
  const { history, hasOlder, loadOlder } = work;
  const oldest = oldestSeq(history);
  const drawn = history === undefined ? messages : messages.filter((message) => message.seq < 0 || (oldest !== null && message.seq >= oldest));
  const blocks = blocksOf(history);
  for (const [id, block] of blocks) {
    if (block.running || id === liveBlockId) {
      blocks.delete(id);
    }
  }
  // No messages with Ankur: the pane is the empty state alone. Work the agent did for itself is not drawn above "No messages yet" (a
  // block follows a message), and there is no "View more" for history that has nothing to show.
  const isEmpty = messages.length === 0;
  const items = isEmpty ? [] : threadItems(drawn, blocks, history !== undefined && !hasOlder);
  // "View more" keeps the reader's place: the height the older page adds above is taken off the scroll once it is drawn.
  const anchorRef = useRef<{ height: number; top: number; first: string | undefined } | null>(null);
  const firstKey = items[0]?.kind === "work" ? items[0].block.id : items[0] === undefined ? undefined : messageKey(items[0].message);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const pane = scrollRef.current;
    if (anchor === null || pane === null || firstKey === anchor.first) {
      return;
    }
    anchorRef.current = null;
    pane.scrollTop = anchor.top + (pane.scrollHeight - anchor.height);
  }, [firstKey, scrollRef]);
  useEffect(() => {
    if (work.olderError !== null) {
      anchorRef.current = null;
    }
  }, [work.olderError]);
  const viewMore = () => {
    const pane = scrollRef.current;
    if (pane !== null) {
      anchorRef.current = { height: pane.scrollHeight, top: pane.scrollTop, first: firstKey };
    }
    void loadOlder();
  };
  // A block whose earlier entries sit on an older page reads them in when it is opened, in the reader's place; the page may carry older messages too.
  const loadEarlier = () => {
    viewMore();
    window.setTimeout(() => {
      anchorRef.current = null;
    }, 1500);
  };

  return (
    <div className="absolute inset-0">
      {headerPad > 0 ? <ScrollEdge edge="top" size={headerPad + STRIP_REACH_PX} /> : null}
      {composerPad > 0 ? <ScrollEdge edge="bottom" size={composerPad + STRIP_REACH_PX} /> : null}
      <AnimatePresence initial={false}>
        {ready && isEmpty && load ? (
          <motion.div
            key="empty"
            {...FADE}
            className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-8 [&>*]:pointer-events-auto"
            style={{ paddingBottom: composerPad }}
          >
            {load.error ? (
              <p role="alert" data-selectable className="max-w-[16rem] text-center text-[13px] leading-relaxed text-error">
                Couldn't load messages. {load.error}
              </p>
            ) : (
              <ThreadEmpty name={agentName} agent={agent} onSuggest={onSuggest} />
            )}
          </motion.div>
        ) : null}
        {!ready || (isEmpty && load === null) ? (
          <ThreadSkeleton key="loading" label="Loading messages" bottomPad={composerPad + 16} />
        ) : null}
      </AnimatePresence>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onClick={onDismissKeyboard}
        data-edge-fade="off"
        className="scroll h-full overflow-y-auto overscroll-contain px-3.5 pb-4"
        style={{ paddingTop: headerPad + STRIP_REACH_PX, paddingBottom: composerPad + STRIP_REACH_PX }}
      >
        <motion.div
          ref={listRef}
          onClickCapture={(event) => {
            const button = (event.target as Element).closest("[data-work] button[aria-expanded]");
            const row = button?.closest("[data-work]");
            if (!button || !row) {
              return;
            }
            toggledRef.current = { row, top: row.getBoundingClientRect().top, until: performance.now() + TOGGLE_HOLD_MS };
            if (button.getAttribute("aria-expanded") === "false") {
              const opened = button.classList.contains("work-pill__head") ? row : (button.closest("[data-disclosure]")?.parentElement ?? row);
              window.setTimeout(() => reveal(opened), TOGGLE_HOLD_MS);
            }
          }}
          className="thread-list flex flex-col" initial={false} animate={{ opacity: ready ? 1 : 0 }} transition={{ duration: 0.22 }}>
          {!ready || !hasOlder || isEmpty ? null : (
            <div className="flex flex-col items-center gap-1 pb-2">
              <button type="button" disabled={work.loadingOlder} className="ui-trans ui-hover-fill self-center rounded-full px-3.5 py-1.5 text-[13px] text-ink-muted" onClick={viewMore}>
                {work.loadingOlder ? "Loading…" : "View more"}
              </button>
              {work.olderError === null ? null : (
                <span role="alert" className="text-[12px] text-error">{`Couldn’t load earlier history. ${work.olderError.message}`}</span>
              )}
            </div>
          )}
          <AnimatePresence initial={false}>
            {items.map((item, at) => {
              if (item.kind === "work") {
                const above = items[at - 1];
                const wake = wakeOf(item.block, above?.kind === "message" && above.message.from_user);
                const cause = wakeHeader(wake);
                return (
                  <motion.div key={item.block.id} data-work="" initial={inFlight(item.block.id) ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    {cause === null ? null : (
                      <div data-wake-cause className="px-4 pb-1.5 text-center text-[12px] text-ink-ghost" style={isFailureWake(wake) ? FAILURE_TINT : undefined}>
                        {cause}
                      </div>
                    )}
                    <WorkButton agentId={agent.id} block={item.block} earlier={{ partial: isPartial(item.block, hasOlder), loading: work.loadingOlder, failed: work.olderError !== null, load: loadEarlier }} />
                  </motion.div>
                );
              }
              const { message: msg, index } = item;
              const quote = parseReply(msg.content).quote;
              const original = quote === null ? null : quotedKey(drawn, index, quote);
              return (
              <MessageBubble
                key={messageKey(msg)}
                message={msg}
                rhythm={items[at - 1]?.kind === "work" ? AFTER_WORK : rhythmOf(drawn[index - 1], msg)}
                live={liveRef.current.has(messageKey(msg))}
                onRetry={
                  msg.from_user ? () => onRetry(msg) : undefined
                }
                onCancel={
                  msg.failed ? () => onDismiss(msg.seq) : undefined
                }
                onJumpToQuote={original === null ? undefined : () => flashMessage(scrollRef.current, original)}
              />
              );
            })}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}

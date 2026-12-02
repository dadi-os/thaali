import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import type { WakeEntry, WakeToolCall } from "../../../types/hath";
import { EASE, REVEAL, SLOW_S } from "../../../shared/motion";
import type { WakeThought } from "../../../shared/hooks/useEvents";
import { formatClock } from "../../../shared/lib/ux/time";
import { Expandable } from "../../../shared/ui/Expandable";
import { TextLink } from "../../../shared/ui/Button";
import { Truncate } from "../../../shared/ui/Truncate";
import { AgentLink } from "./AgentLink";
import { Arrive } from "./Arrive";
import { Expand, Rich } from "./Rich";
import { callTarget, prettyJson, rawContent } from "./wakes";

const MONO_TEXT = "block font-numeric text-[12px] leading-4 whitespace-pre-wrap [overflow-wrap:anywhere]";

/** Props of {@link WakeEntryList}. */
export type WakeEntryListProps = {
  /** The entries to draw, oldest first. */
  entries: WakeEntry[];
  /** The agent whose wake it is; a truncated result is fetched under its id. */
  agentId: string;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Selects the agent a message's counterpart names. */
  onSelectAgent: (agentId: string) => void;
};

/** The entries in runs that share a minute, each run with the one clock time it is drawn under. */
function inMinutes(entries: WakeEntry[]): Array<{ clock: string; entries: WakeEntry[] }> {
  const groups: Array<{ clock: string; entries: WakeEntry[] }> = [];
  for (const entry of entries) {
    const clock = formatClock(entry.at);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.clock === clock) {
      last.entries.push(entry);
    } else {
      groups.push({ clock, entries: [entry] });
    }
  }
  return groups;
}

/** The entries of an open wake, oldest to newest: messages as bubbles aligned by direction, model turns as quiet blocks. */
export function WakeEntryList({ entries, agentId, nameOf, onSelectAgent }: WakeEntryListProps) {
  const before = new Map(entries.map((entry, index) => [entry.ord, index === 0 ? null : entries[index - 1]!.at]));
  return (
    <div className="flex flex-col gap-3">
      {inMinutes(entries).map((group) => (
        <div key={group.entries[0]!.ord} className="flex flex-col gap-2">
          <span className="text-[11.5px] text-ink-ghost tabular-nums">{group.clock}</span>
          <AnimatePresence initial={false}>
            {group.entries.map((entry) => (
              <motion.div key={entry.ord} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: SLOW_S, ease: EASE }}>
                {entry.type === "message" ? <MessageBubble entry={entry} nameOf={nameOf} onSelectAgent={onSelectAgent} /> : <TurnBlock entry={entry} agentId={agentId} startedAt={before.get(entry.ord) ?? null} />}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

/** How far from the bottom, in px, the live thinking still counts as followed: new text keeps it at its end. */
const FOLLOW_PX = 24;

/**
 * The Thinking of a running wake's step in flight: all of it the client has seen, append-only (see `shared/lib/thought`),
 * growing in place under a pulsing dot. A long thought scrolls inside a cap of 40% of the window, kept at its newest text
 * while the reader is at its end. It is not a live region: a screen reader reads it when asked, not at every word. When the
 * step is written as a turn it closes (its height easing away, at once under reduced motion) and the turn's collapsed
 * "Thought for …" row and its tool calls take its place. Nothing when there is none.
 */
export function LiveThinking({ thought }: { thought: WakeThought | null }) {
  const reduced = useReducedMotion() ?? false;
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const el = box.current;
    if (el !== null && following.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [thought?.text]);
  return (
    <AnimatePresence initial={false}>
      {thought === null ? null : (
        <motion.div
          key={`live-thinking-${thought.step}`}
          aria-label="Thinking now"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.2, ease: EASE }}
          className="overflow-hidden"
        >
          <div className="flex flex-col gap-1 border-l border-sage-line pl-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
              <span className="dot dot-pulse size-1.5 rounded-full bg-sage" />
              Thinking
            </span>
            <div
              ref={box}
              onScroll={(event) => {
                const el = event.currentTarget;
                following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_PX;
              }}
              className="max-h-[40vh] overflow-y-auto"
            >
              <span data-selectable className="block text-[12px] leading-[17px] whitespace-pre-wrap text-ink-muted italic [overflow-wrap:anywhere]">
                {thought.text}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** How long a turn thought, from the entry before it (when its step began) to the turn (when it was written): "Thought for 12s". */
export function thoughtFor(startedAt: string | null, endedAt: string): string {
  if (startedAt === null) {
    return "Thought";
  }
  const seconds = Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 1) {
    return "Thought";
  }
  return seconds < 60 ? `Thought for ${seconds}s` : `Thought for ${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** One message of the wake: received at the left, sent at the right, under its counterpart's name and the time. */
function MessageBubble({ entry, nameOf, onSelectAgent }: { entry: Extract<WakeEntry, { type: "message" }>; nameOf: WakeEntryListProps["nameOf"]; onSelectAgent: WakeEntryListProps["onSelectAgent"] }) {
  const [open, setOpen] = useState(false);
  const received = entry.direction === "received";
  const counterpartId = received ? entry.message.from_agent_id : entry.message.to_agent_id;
  const notice = entry.message.kind === "notice";
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${received ? "items-start" : "items-end"}`}>
      <span className="flex max-w-full items-center gap-1.5 text-[11.5px] text-ink-muted">
        <span>
          {notice ? "Note from hath" : received ? "From " : "To "}
          {notice ? null : <span data-selectable className="font-semibold [overflow-wrap:anywhere]"><AgentLink agentId={counterpartId} name={nameOf(counterpartId)} onSelect={onSelectAgent} /></span>}
        </span>
      </span>
      <div data-selectable className={`max-w-[92%] min-w-0 rounded-[12px] border px-3 py-2 text-[13px] leading-[18px] ${notice ? "border-dashed border-rule bg-transparent text-ink-muted" : received ? "border-transparent bg-sage-fill" : "border-glass-border bg-bone-raised"}`}>
        <Expand lines={5} lineHeight={18} open={open} onToggle={() => setOpen(!open)}>
          <span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.message.content}</span>
        </Expand>
      </div>
    </div>
  );
}

/**
 * One model turn, in the order it happened: its thinking as one collapsed row ("Thought for 12s", opened to read it all), what
 * it said, then a line per tool call (several when it called them at once).
 */
function TurnBlock({ entry, agentId, startedAt }: { entry: Extract<WakeEntry, { type: "turn" }>; agentId: string; startedAt: string | null }) {
  const [thinkingOpen, setThinkingOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5 border-l border-rule pl-3">
      {entry.thinking === null ? null : (
        <Expandable look="row" open={thinkingOpen} onToggle={() => setThinkingOpen(!thinkingOpen)} title={<span className="font-semibold">{thoughtFor(startedAt, entry.at)}</span>}>
          <span data-selectable className="block text-[12px] leading-[17px] whitespace-pre-wrap text-ink-muted [overflow-wrap:anywhere]">{entry.thinking}</span>
        </Expandable>
      )}
      {entry.text === null ? null : <Rich source={entry.text} size={13} lineHeight={19} />}
      {entry.calls.map((call) => (
        <CallRow key={call.id} call={call} agentId={agentId} />
      ))}
    </div>
  );
}

/** One tool call as a line (state dot, name, target, a cut-short mark) that opens to its input and result. */
function CallRow({ call, agentId }: { call: WakeToolCall; agentId: string }) {
  const [open, setOpen] = useState(false);
  const [wantFull, setWantFull] = useState(false);
  const { result } = call;
  const full = useQuery({
    queryKey: ["agent-log", agentId, call.log_id],
    queryFn: () => hath.getLog(agentId, call.log_id!),
    enabled: wantFull && call.log_id !== null,
  });
  const target = callTarget(call.input);
  return (
    <Expandable
      look="row"
      open={open}
      onToggle={() => setOpen(!open)}
      title={
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={`flex-none font-numeric text-[12px] leading-[16px] ${result?.is_error ? "text-error" : "text-ink"}`}>{call.name}</span>
          <Truncate text={target} className="ui-mono min-w-0 flex-1" />
        </span>
      }
      trailing={result === null ? <span role="status" className="text-sage-text">running</span> : result.is_error ? <span className="text-error">error</span> : result.truncated ? <span className="text-ink-ghost">cut short</span> : undefined}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="ui-label text-[11px]">Input</span>
          <span data-selectable className={MONO_TEXT}>{prettyJson(call.input)}</span>
        </div>
        {result === null ? null : (
          <div className="flex flex-col gap-0.5">
            <span className="ui-label text-[11px]">{result.truncated ? `Result (first ${result.content.length} of ${result.chars} characters)` : "Result"}</span>
            <span data-selectable className={`${MONO_TEXT} ${result.is_error ? "text-error" : ""}`}>{prettyJson(result.content)}</span>
            {result.truncated && call.log_id !== null && !wantFull ? (
              <TextLink className="self-start text-[12px]" onClick={() => setWantFull(true)}>
                Show full result
              </TextLink>
            ) : null}
          </div>
        )}
        <AnimatePresence initial={false}>
          {wantFull ? (
            <motion.div key="full" {...REVEAL} className="overflow-hidden">
              <div className="flex flex-col gap-0.5">
                <span className="ui-label text-[11px]">Full result</span>
                {full.error !== null ? <span data-selectable className="text-[12px] text-error">{full.error.message}</span> : null}
                <Arrive ready={full.data !== undefined || full.error !== null} skeleton={<span className="sk h-3 w-full" />}>
                  {full.data === undefined ? null : <span data-selectable className={MONO_TEXT}>{prettyJson(rawContent(full.data.log))}</span>}
                </Arrive>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </Expandable>
  );
}

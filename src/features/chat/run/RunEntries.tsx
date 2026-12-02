import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import type { RunEntry, RunToolCall } from "../../../types/hath";
import { EASE, REVEAL, SLOW_S } from "../../../shared/motion";
import type { HeldThought } from "../../../shared/lib/thought";
import { copyText } from "../../../shared/desktop/clipboard";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { Icon } from "../../../shared/ui/Icon";
import { ProcessingMark } from "../ActivityChip";
import { Expandable } from "../../../shared/ui/Expandable";
import { TextLink } from "../../../shared/ui/Button";
import { AgentLink } from "../../agents/sheet/AgentLink";
import { Arrive } from "./Arrive";
import { Expand, Rich } from "./Rich";
import { callTarget, inputFields, prettyJson, rawContent } from "./words";

const MONO_TEXT = "block font-numeric text-[12px] leading-4 whitespace-pre-wrap [overflow-wrap:anywhere]";

/** Props of {@link RunEntryList}. */
export type RunEntryListProps = {
  /** The entries to draw, oldest first. */
  entries: RunEntry[];
  /** The agent whose run it is; a truncated result is fetched under its id. */
  agentId: string;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Selects the agent a message's counterpart names. */
  onSelectAgent: (agentId: string) => void;
};

/**
 * The entries of an open run, oldest to newest, on one left edge with no clock column: messages as bubbles aligned by
 * direction, and each model turn's thought, words and tool calls as flat rows.
 */
export function RunEntryList({ entries, agentId, nameOf, onSelectAgent }: RunEntryListProps) {
  const before = new Map(entries.map((entry, index) => [entry.ord, index === 0 ? null : entries[index - 1]!.at]));
  return (
    <div className="flex flex-col gap-1">
      <AnimatePresence initial={false}>
        {entries.map((entry) => (
          <motion.div key={entry.ord} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: SLOW_S, ease: EASE }}>
            {entry.type === "message" ? (
              <div className="py-1.5">
                <MessageBubble entry={entry} nameOf={nameOf} onSelectAgent={onSelectAgent} />
              </div>
            ) : (
              <TurnBlock entry={entry} agentId={agentId} startedAt={before.get(entry.ord) ?? null} />
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** How far from the bottom, in px, the live thinking still counts as followed: new text keeps it at its end. */
const FOLLOW_PX = 24;

/**
 * The Thinking of a running run's step in flight: all of it so far (see `shared/lib/thought`),
 * growing in place under a pulsing dot. A long thought scrolls inside a cap of 40% of the window, kept at its newest text
 * while the reader is at its end. It is not a live region: a screen reader reads it when asked, not at every word. When the
 * step is written as a turn it closes (its height easing away, at once under reduced motion) and the turn's collapsed
 * "Thought for …" row and its tool calls take its place. Nothing when there is none.
 */
export function LiveThinking({ thought }: { thought: HeldThought | null }) {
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

/** One message of the run: received at the left, sent at the right, under its counterpart's name and the time. */
function MessageBubble({ entry, nameOf, onSelectAgent }: { entry: Extract<RunEntry, { type: "message" }>; nameOf: RunEntryListProps["nameOf"]; onSelectAgent: RunEntryListProps["onSelectAgent"] }) {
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
 * One model turn, in the order it happened, each part a flat row on the list's edge: its thinking as one collapsed row ("Thought
 * for 12s", opened to read it all), what it said, then a row per tool call (several when it called them at once).
 */
function TurnBlock({ entry, agentId, startedAt }: { entry: Extract<RunEntry, { type: "turn" }>; agentId: string; startedAt: string | null }) {
  const [thinkingOpen, setThinkingOpen] = useState(false);
  return (
    <div className="flex flex-col gap-0.5">
      {entry.thinking === null ? null : (
        <Expandable look="row" flush icon="sparkles" open={thinkingOpen} onToggle={() => setThinkingOpen(!thinkingOpen)} title={<span className="text-[12.5px] font-medium text-ink-muted">{thoughtFor(startedAt, entry.at)}</span>}>
          <span data-selectable className="block border-l-2 border-rule pl-2.5 text-[12.5px] leading-[18px] whitespace-pre-wrap text-ink-muted [overflow-wrap:anywhere]">{entry.thinking}</span>
        </Expandable>
      )}
      {entry.text === null ? null : (
        <div className="px-1.5 py-1">
          <Rich source={entry.text} size={13} lineHeight={19} />
        </div>
      )}
      {entry.calls.map((call) => (
        <CallRow key={call.id} call={call} agentId={agentId} />
      ))}
    </div>
  );
}

/** How a call ended, quietly, at its row's end: working dots, an error, cut short, or a check. */
function CallState({ result }: { result: RunToolCall["result"] }) {
  if (result === null) {
    return (
      <span role="status" aria-label="Working" className="inline-flex">
        <ProcessingMark />
      </span>
    );
  }
  if (result.is_error) {
    return <span className="text-error">error</span>;
  }
  if (result.truncated) {
    return <span className="text-ink-ghost">cut short</span>;
  }
  return (
    <span aria-label="Done" className="inline-flex text-ink-ghost">
      <Icon name="check" size={12} />
    </span>
  );
}

/** A block of tool text: monospaced, in a quiet well that scrolls on its own past a cap; right-click copies all of it. */
function MonoWell({ text, error = false, label }: { text: string; error?: boolean; label: string }) {
  const context = useContextActions(() => [{ id: "run.copy", label: `Copy ${label.toLowerCase()}`, icon: "copy", run: () => copyText(text) }]);
  return (
    <div {...context} className="max-h-[240px] overflow-auto rounded-[8px] bg-bone-raised px-2.5 py-2 shadow-[inset_0_0_0_1px_var(--rule)]">
      <span data-selectable className={`${MONO_TEXT} ${error ? "text-error" : "text-ink"}`}>
        {text}
      </span>
    </div>
  );
}

/** A labelled part of an opened call: Input, Result. */
function CallPart({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline gap-2">
        <span className="ui-label text-[11px]">{label}</span>
        {note === undefined ? null : <span className="text-[11.5px] text-ink-ghost">{note}</span>}
      </span>
      {children}
    </div>
  );
}

/** A call's input as key and value rows: muted keys in a column, values in ink that wrap; structure and anything else as JSON. */
function CallInput({ input }: { input: unknown }) {
  const fields = inputFields(input);
  const context = useContextActions(() => [{ id: "run.copy-input", label: "Copy input", icon: "copy", run: () => copyText(prettyJson(input)) }]);
  if (fields === null) {
    return <MonoWell text={prettyJson(input)} label="Input" />;
  }
  if (fields.length === 0) {
    return <span className="text-[12.5px] text-ink-ghost">No arguments</span>;
  }
  return (
    <div {...context} className="grid grid-cols-[minmax(64px,max-content)_minmax(0,1fr)] gap-x-3 gap-y-1">
      {fields.map((field) => (
        <Fragment key={field.key}>
          <span className="pt-px text-[11.5px] leading-[18px] text-ink-muted">{field.key}</span>
          {field.structured ? (
            <MonoWell text={field.value} label={field.key} />
          ) : (
            <span data-selectable className="text-[12.5px] leading-[18px] text-ink whitespace-pre-wrap [overflow-wrap:anywhere]">
              {field.value}
            </span>
          )}
        </Fragment>
      ))}
    </div>
  );
}

/** One tool call as a flat row, its name then what it acts on and how it ended, that opens to its input and result. */
function CallRow({ call, agentId }: { call: RunToolCall; agentId: string }) {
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
      flush
      icon="wrench"
      open={open}
      onToggle={() => setOpen(!open)}
      title={
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className={`flex-none font-numeric text-[12px] leading-[16px] ${result?.is_error ? "text-error" : "text-ink"}`}>{call.name}</span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-muted" title={target}>
            {target}
          </span>
        </span>
      }
      trailing={<CallState result={result} />}
    >
      <div className="flex flex-col gap-3">
        <CallPart label="Input">
          <CallInput input={call.input} />
        </CallPart>
        {result === null ? null : (
          <CallPart label={result.is_error ? "Error" : "Result"} note={result.truncated ? `first ${result.content.length.toLocaleString()} of ${result.chars.toLocaleString()} characters` : undefined}>
            <MonoWell text={prettyJson(result.content)} error={result.is_error} label="Result" />
            {result.truncated && call.log_id !== null && !wantFull ? (
              <TextLink className="self-start text-[12px]" onClick={() => setWantFull(true)}>
                Show full result
              </TextLink>
            ) : null}
          </CallPart>
        )}
        <AnimatePresence initial={false}>
          {wantFull ? (
            <motion.div key="full" {...REVEAL} className="overflow-hidden">
              <CallPart label="Full result">
                {full.error !== null ? <span data-selectable className="text-[12px] text-error">{full.error.message}</span> : null}
                <Arrive ready={full.data !== undefined || full.error !== null} skeleton={<span className="sk h-3 w-full" />}>
                  {full.data === undefined ? null : <MonoWell text={prettyJson(rawContent(full.data.log))} label="Full result" />}
                </Arrive>
              </CallPart>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </Expandable>
  );
}

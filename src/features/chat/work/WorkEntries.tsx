import { Fragment, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { hath } from "../../../shared/api";
import { isReport, type WorkEntry, type WorkToolCall } from "../../../types/hath";
import { REVEAL } from "../../../shared/motion";
import type { HeldThought } from "../../../shared/lib/thought";
import { copyText } from "../../../shared/desktop/clipboard";
import { useContextActions } from "../../../shared/interaction/contextMenu";
import { Icon } from "../../../shared/ui/Icon";
import { ProcessingMark } from "./ProcessingMark";
import { Expandable } from "../../../shared/ui/Expandable";
import { TextLink } from "../../../shared/ui/Button";
import { Arrive } from "./Arrive";
import { ThoughtRow, tidy } from "./Thinking";
import { FAILURE_TINT, REPORT_WORDS } from "./wake";
import { Rich } from "./Rich";
import { callLink } from "./links";
import { useAgentIds, WorkLinkView } from "./WorkLinkView";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import { callTarget, inputFields, middleCut, prettyJson, rawContent } from "./words";

const MONO_TEXT = "block font-numeric text-[12px] leading-4 whitespace-pre-wrap [overflow-wrap:anywhere]";

/** Props of {@link WorkEntryList}. */
export type WorkEntryListProps = {
  /** The entries to draw, oldest first. */
  entries: WorkEntry[];
  /** The agent whose work it is; a truncated result is fetched under its id. */
  agentId: string;
};

/**
 * The entries of an open work block, oldest to newest, on one left edge with no clock column: each model turn's thought, words
 * and tool calls as flat rows (thoughts inline, in order; a reminder that started the block is the thread's marker above it, not a row), what reached the agent that is not a thread message (another agent's message, a reminder, one of Hath's reports) as a quiet
 * labelled row, and where its work stopped on an error.
 */
export function WorkEntryList({ entries, agentId }: WorkEntryListProps) {
  return (
    <div className="flex flex-col gap-1">
      {entries
        .filter((entry) => !(entry.ord === 0 && entry.type === "message" && entry.message.kind === "reminder"))
        .map((entry) => (
          <div key={entry.ord} className="work-entry">
            {entry.type === "turn" ? <TurnBlock entry={entry} agentId={agentId} /> : entry.type === "message" ? <ArrivalRow message={entry.message} /> : entry.type === "unsupported" ? <UnsupportedRow what={entry.what} /> : <FailureRow />}
          </div>
        ))}
    </div>
  );
}

/** Who an arrival is from, in words: "statement-helper sent a message", "Reminder", "Helper reported". */
export function arrivalLabel(message: Extract<WorkEntry, { type: "message" }>["message"]): string {
  if (message.kind === "reminder") {
    return "Reminder";
  }
  if (isReport(message.kind)) {
    return REPORT_WORDS[message.kind];
  }
  return message.from_agent_id === null ? "A message arrived" : `${message.from_agent_id} sent a message`;
}

/**
 * Something that reached the agent while it worked: another agent's message, a reminder, one of Hath's reports. A quiet row, in order with
 * the thoughts and calls around it, that names the sender (a link to that agent's thread) and shows a gray excerpt cut short with "Read more" (opened in place), so
 * a long draft never reads as the agent's own words or its reply to Ankur.
 */
function ArrivalRow({ message }: { message: Extract<WorkEntry, { type: "message" }>["message"] }) {
  const agents = useAgentIds();
  // Another agent's own message names its sender as a link to that agent's thread; a reminder or one of Hath's reports has no one to open.
  const sender = message.kind === "message" && message.from_agent_id !== null && agents.has(message.from_agent_id) ? message.from_agent_id : null;
  return (
    <div className="flex flex-col gap-0.5 px-1.5 py-0.5">
      <span className="text-[12px] text-ink-ghost" style={message.kind === "failure" ? FAILURE_TINT : undefined}>
        {sender === null ? arrivalLabel(message) : (
          <>
            <WorkLinkView link={{ kind: "agent", agentId: sender }} /> sent a message
          </>
        )}
      </span>
      <ThoughtRow text={message.content} quiet />
    </div>
  );
}

/** An entry of a kind this version of Dadi does not know: named, never drawn as something else. */
function UnsupportedRow({ what }: { what: string }) {
  return (
    <div className="px-1.5 py-0.5 text-[12px] text-ink-ghost" title={what}>
      Not supported by this version of Dadi. Update to see it.
    </div>
  );
}

/** Where the agent's work stopped on an error: Hath's failure entry, in the error tone. */
function FailureRow() {
  return (
    <div role="alert" className="flex items-center gap-1.5 px-1.5 py-1 text-[12.5px] font-medium text-error">
      <Icon name="alert" size={13} />
      Work stopped on an error
    </div>
  );
}

/**
 * The Thinking of a running block's model call in flight: all of it so far (see `shared/lib/thought`), growing in place under a pulsing
 * dot, in the thread's own flow so the thread follows its newest line (see `thread/scroll.ts`). It is not a live region: a
 * screen reader reads it when asked, not at every word. When the step is written as a turn it goes and the turn's thought and its tool calls take its place. Nothing when
 * there is none.
 */
export function LiveThinking({ thought }: { thought: HeldThought | null }) {
  if (thought === null) {
    return null;
  }
  return (
    <div key={`live-thinking-${thought.step}`} aria-label="Thinking now" className="work-entry">
      <div className="flex flex-col gap-1 border-l-2 border-sage-line px-1.5 pl-2.5">
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
          <span className="dot dot-pulse size-1.5 rounded-full bg-sage" />
          Thinking
        </span>
        <span data-selectable className="block text-[13.5px] leading-[20px] whitespace-pre-wrap text-ink-muted italic [overflow-wrap:anywhere]">
          {tidy(thought.text)}
        </span>
      </div>
    </div>
  );
}

/**
 * One model turn, in the order it happened, each part a flat row on the list's edge: its thinking as a thought (the thread's own
 * thinking treatment, with "Read more" when long), what it said, then a row per tool call (several when it called them at once).
 * Thoughts sit between the calls around them, never folded into a group.
 */
function TurnBlock({ entry, agentId }: { entry: Extract<WorkEntry, { type: "turn" }>; agentId: string }) {
  return (
    <div className="flex flex-col gap-1">
      {entry.thinking === null || tidy(entry.thinking) === "" ? null : <ThoughtRow text={entry.thinking} />}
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

/** A box path as a row names it: from the dadi home down, cut in its middle when long; the link's tooltip has all of it. */
export function homePath(path: string): string {
  return middleCut(path === BOX_HOME ? "Home" : path.slice(BOX_HOME.length + 1), 64);
}

/** How a call ended, quietly, at its row's end: working dots, an error, cut short, or a check. */
function CallState({ result }: { result: WorkToolCall["result"] }) {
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
  const context = useContextActions(() => [{ id: "work.copy", label: `Copy ${label.toLowerCase()}`, icon: "copy", run: () => copyText(text) }]);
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
  const context = useContextActions(() => [{ id: "work.copy-input", label: "Copy input", icon: "copy", run: () => copyText(prettyJson(input)) }]);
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

/**
 * One tool call as a flat row, its name then what it acts on and how it ended, that opens to its input and result. What it acts
 * on is a link when the app can open it (see `callLink`): a file opens the explorer, an agent its thread, a public page its site,
 * and a steer names its tab or terminal as a link before the words it was given.
 */
function CallRow({ call, agentId }: { call: WorkToolCall; agentId: string }) {
  const [open, setOpen] = useState(false);
  const [wantFull, setWantFull] = useState(false);
  const { result } = call;
  const full = useQuery({
    queryKey: ["agent-log", agentId, call.log_id],
    queryFn: () => hath.getLog(agentId, call.log_id!),
    enabled: wantFull && call.log_id !== null,
  });
  const target = callTarget(call.input);
  const link = callLink(call, useAgentIds(), agentId);
  // A steer's target text is its message, so its tab or terminal is named before it; any other link is the target itself.
  const beside = link !== null && (link.kind === "tab" || link.kind === "task");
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
          {link === null ? null : (
            <span data-work-link={link.kind} className={`min-w-0 truncate text-[12.5px] ${beside ? "max-w-[45%] flex-none" : "flex-1"}`}>
              <WorkLinkView link={link} label={beside ? undefined : link.kind === "file" ? homePath(link.path) : target} />
            </span>
          )}
          {link !== null && !beside ? null : (
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-muted" title={target}>
              {target}
            </span>
          )}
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

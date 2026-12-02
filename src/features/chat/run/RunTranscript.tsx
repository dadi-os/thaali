import type { RunEntry, RunRecord } from "../../../types/hath";
import { StateView } from "../../../shared/states/ModuleState";
import { Arrive } from "./Arrive";
import { LiveThinking, RunEntryList } from "./RunEntries";
import { useRun, useRunThought } from "./useRuns";

/** The most entry blocks the loading skeleton draws. */
const SKELETON_ENTRIES = 4;

/** The loading stand-in of an open run, shaped like it: a block per entry the run counted (at most {@link SKELETON_ENTRIES}). */
function RunSkeleton({ run }: { run: RunRecord }) {
  const entries = Math.min(SKELETON_ENTRIES, Math.max(1, run.counts.tool_calls + run.counts.messages_received + run.counts.messages_sent));
  return (
    <div className="flex flex-col gap-3 pt-1" aria-label="Loading run">
      <div className="flex flex-col gap-2.5">
        {Array.from({ length: entries }, (_, index) => (
          <div key={index} className="flex flex-col gap-1.5 border-l border-rule pl-3">
            <span className="sk h-3 w-[30%]" />
            <span className="sk h-3 w-full" />
            <span className="sk h-3 w-[70%]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Props of {@link RunTranscript}. */
export type RunTranscriptProps = {
  run: RunRecord;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Selects an agent a message of the run names. */
  onSelectAgent: (agentId: string) => void;
  /** Leave out the messages between the agent and Ankur: the thread already shows them. */
  omitThreadMessages?: boolean;
};

/** Whether an entry is a message between the agent and Ankur. */
function isThreadMessage(entry: RunEntry): boolean {
  return entry.type === "message" && (entry.message.from_agent_id === null || entry.message.to_agent_id === null);
}

/**
 * The entries of a run, or why they are not there: loading, failed, or aged out. The whole run is read first and then revealed at
 * once. While it runs it stays live: Hath's events read it again (new entries fade in where they land), and the step in flight,
 * not yet written as a turn, shows all of its thinking as it streams; once the turn is written it takes the live one's place.
 * The thread's "Worked for" rows draw it.
 */
export function RunTranscript({ run, nameOf, onSelectAgent, omitThreadMessages = false }: RunTranscriptProps) {
  const detail = useRun(run.agent_id, run.id, true);
  const all = detail.data?.entries ?? [];
  const entries = omitThreadMessages ? all.filter((entry) => !isThreadMessage(entry)) : all;
  const running = (detail.data?.run.outcome ?? run.outcome) === "running";
  const thought = useRunThought(run.agent_id, run.id, running, detail.data?.in_flight ?? null);
  const turns = all.filter((entry) => entry.type === "turn").length;
  const thinking = thought !== null && thought.step > turns ? thought : null;
  if (detail.error !== null && detail.data === undefined) {
    return (
      <div className="pt-1">
        <StateView kind="error" compact title="Could not read this run" detail={detail.error.message} onRetry={() => void detail.refetch()} />
      </div>
    );
  }
  return (
    <Arrive ready={detail.data !== undefined} skeleton={<RunSkeleton run={run} />}>
      <div className="flex flex-col gap-3 pt-1">
        {run.activity_trimmed ? <span className="text-[12.5px] text-ink-muted">Details expired</span> : null}
        {entries.length === 0 && thinking === null ? (
          <span className="text-[12.5px] text-ink-muted">{run.activity_trimmed ? "No messages were kept." : "Nothing recorded yet."}</span>
        ) : entries.length === 0 ? null : (
          <RunEntryList entries={entries} agentId={run.agent_id} nameOf={nameOf} onSelectAgent={onSelectAgent} />
        )}
        <LiveThinking thought={thinking} />
      </div>
    </Arrive>
  );
}

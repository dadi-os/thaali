import { useEffect, useState } from "react";
import type { RunRecord } from "../../../types/hath";
import { formatSpan } from "../../../shared/lib/ux/time";
import { countNoun } from "../../../shared/lib/ux/plural";
import { Expandable } from "../../../shared/ui/Expandable";
import { RunTranscript } from "./RunTranscript";
import { runSpan } from "./thread";

/** How often a running row's elapsed time moves on, in ms. */
const TICK_MS = 1000;

/** A run's elapsed time, ticking each second on its own so the row around it never draws again for the clock. */
function Elapsed({ run }: { run: RunRecord }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return <span aria-hidden>{formatSpan(runSpan(run, now))}</span>;
}

/** Props of {@link RunThreadRow}. */
export type RunThreadRowProps = {
  run: RunRecord;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Selects an agent a message of the run names. */
  onSelectAgent: (agentId: string) => void;
};

/**
 * One run of the agent in the thread, whatever started it, as one quiet line between the messages: "Worked for 3m · 6 tool
 * calls", "Failed after 40s" in the error tone, and "Working · 12s" ticking while it goes on. Opened, it is the run's transcript (each thought a collapsed "Thought for 12s" row,
 * then its tool calls, then its words), without the messages the thread already shows, inside a cap so a long run scrolls on its
 * own. A running run is open, live (its whole current thought and its calls in flight), and stays open through its steps; when it
 * ends it closes, unless Ankur opened or closed it himself. Its transcript is read only while it is open.
 */
export function RunThreadRow({ run, nameOf, onSelectAgent }: RunThreadRowProps) {
  const running = run.ended_at === null;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? running;
  const failed = run.outcome === "failed";
  const span = formatSpan(runSpan(run, Date.now()));
  const calls = run.counts.tool_calls;
  const what = running ? "Working" : failed ? `Failed after ${span}` : `Worked for ${span}`;
  return (
    <div className={`run-row ${failed ? "run-row--failed" : ""}`} data-run-id={run.id}>
      <Expandable
        look="row"
        icon={failed ? "alert" : "bolt"}
        open={open}
        onToggle={() => setChosen(!open)}
        title={
          <span className="inline-flex min-w-0 items-baseline gap-1.5">
            <span className="truncate">{what}</span>
            {running ? (
              <span className="flex-none tabular-nums">
                <span className="sr-only">{`, started ${span} ago`}</span>· <Elapsed run={run} />
              </span>
            ) : null}
            {calls > 0 ? <span className="flex-none text-ink-ghost">{`· ${calls} tool ${countNoun(calls, "call")}`}</span> : null}
          </span>
        }
      >
        <div className="run-row__transcript">
          {failed && run.error !== null ? <p data-selectable className="m-0 pb-1 text-[12.5px] leading-[17px] text-error [overflow-wrap:anywhere]">{run.error}</p> : null}
          <RunTranscript run={run} nameOf={nameOf} onSelectAgent={onSelectAgent} omitThreadMessages />
        </div>
      </Expandable>
    </div>
  );
}

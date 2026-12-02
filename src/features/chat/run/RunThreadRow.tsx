import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { RunRecord, RunUsage } from "../../../types/hath";
import { formatSpan } from "../../../shared/lib/ux/time";
import { countNoun } from "../../../shared/lib/ux/plural";
import { EASE } from "../../../shared/motion";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { ProcessingMark } from "../ActivityChip";
import { RunTranscript } from "./RunTranscript";
import { runSpan } from "./thread";
import { useRun } from "./useRuns";
import { compactTokens, runSpanWords, runTokens, yieldCalls } from "./words";

/** How the run's transcript opens and closes: its height eases over 220 ms while it fades, at once under reduced motion. */
const OPEN = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: "auto" },
  exit: { opacity: 0, height: 0 },
  transition: { height: { duration: 0.22, ease: EASE }, opacity: { duration: 0.18, ease: EASE, delay: 0.04 } },
} as const;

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

/** The run's usage in full, for the tooltip on its button: the total, then each part, then how many model calls. */
function UsageBreakdown({ usage }: { usage: RunUsage }) {
  const line = (label: string, count: number) => (
    <span className="flex justify-between gap-4">
      <span>{label}</span>
      <span className="tabular-nums">{count.toLocaleString()}</span>
    </span>
  );
  return (
    <span className="flex min-w-[180px] flex-col gap-0.5">
      <span className="font-semibold">{`${runTokens(usage).toLocaleString()} tokens processed`}</span>
      {line("Read from cache", usage.cache_read)}
      {line("Written to cache", usage.cache_write)}
      {line("Read fresh", usage.input_tokens)}
      {line("Written", usage.output_tokens)}
      {line(countNoun(usage.calls, "Model call", "Model calls"), usage.calls)}
    </span>
  );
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
 * One run of the agent in the thread, whatever started it: a compact button centred between the messages, "Worked for 3 min ·
 * 6 tool calls · 264k tokens" (every token its calls processed; the parts are in its tooltip), "Failed after 40s" in the error
 * tone, and "Working · 12s" ticking beside the working dots while it goes on. It carries no time of its own. Opened, it is the
 * run's transcript (each thought a collapsed "Thought for 12s" row, then its tool calls, then its words), without the messages
 * the thread already shows, inside a cap so a long run scrolls on its own. A running run is open, live, and stays open through
 * its steps; when it ends it closes, unless Ankur opened or closed it himself. Its transcript is read only while it is open.
 */
export function RunThreadRow({ run, nameOf, onSelectAgent }: RunThreadRowProps) {
  const reduced = useReducedMotion() ?? false;
  const running = run.ended_at === null;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? running;
  const failed = run.outcome === "failed";
  const ms = runSpan(run, Date.now());
  // Hath counts every tool call, `yield` (the end of a turn) too; once the run's entries are read its yields come off.
  const detail = useRun(run.agent_id, run.id, false).data;
  const calls = Math.max(0, run.counts.tool_calls - (detail === undefined ? 0 : yieldCalls(detail.entries)));
  const tokens = runTokens(run.usage);
  const what = running ? "Working" : failed ? `Failed after ${runSpanWords(ms)}` : `Worked for ${runSpanWords(ms)}`;
  const button = (
    <button type="button" className="run-btn ui-trans" aria-expanded={open} onClick={() => setChosen(!open)}>
      {running ? (
        <ProcessingMark />
      ) : failed ? (
        <Icon name="alert" size={13} />
      ) : (
        <span className="run-btn__bolt">
          <Icon name="bolt" size={11} style={{ fill: "currentColor", strokeLinejoin: "round" }} />
        </span>
      )}
      <span className="min-w-0 truncate">
        {what}
        {running ? (
          <>
            <span className="sr-only">{`, started ${formatSpan(ms)} ago`}</span>
            {" · "}
            <Elapsed run={run} />
          </>
        ) : null}
        {calls > 0 ? <span className="run-btn__quiet">{` · ${calls} tool ${countNoun(calls, "call")}`}</span> : null}
        {tokens > 0 ? <span className="run-btn__quiet">{` · ${compactTokens(tokens)} tokens`}</span> : null}
      </span>
      <Caret points={open ? "down" : "right"} line="row" />
    </button>
  );
  return (
    <div className={`run-row ${failed ? "run-row--failed" : ""} ${running ? "run-row--running" : ""}`} data-run-id={run.id}>
      <div className="flex justify-center">{tokens > 0 ? <Tooltip content={<UsageBreakdown usage={run.usage} />}>{button}</Tooltip> : button}</div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="content" {...OPEN} transition={reduced ? { duration: 0 } : OPEN.transition} className="overflow-hidden">
            <div className="pt-2 pb-1">
              <div className="run-row__transcript">
                {failed && run.error !== null ? <p data-selectable className="m-0 pb-1 text-[12.5px] leading-[17px] text-error [overflow-wrap:anywhere]">{run.error}</p> : null}
                <RunTranscript run={run} nameOf={nameOf} onSelectAgent={onSelectAgent} omitThreadMessages />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

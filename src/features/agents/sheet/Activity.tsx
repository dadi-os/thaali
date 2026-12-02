import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { FADE } from "../../../shared/motion";
import { InsetCard, KeyValue } from "../../../shared/components/Module";
import { formatRelative } from "../../../shared/lib/ux/time";
import { Button } from "../../../shared/ui/Button";
import { StaleBanner, StateView } from "../../../shared/states/ModuleState";
import { RunRow } from "./RunRow";
import { useRun, useRunList } from "./useRuns";
import { nowLine } from "./runs";

/** Props of {@link Activity}. */
export type ActivityProps = {
  agentId: string;
  /** Whether Hath can be reached; nothing is read while it cannot. */
  connected: boolean;
  /** An agent's display name by id; null is Ankur. */
  nameOf: (id: string | null) => string;
  /** Selects the agent that started a run. */
  onSelectAgent: (agentId: string) => void;
  /** The time the section's relative words are measured from. */
  now: number;
};

/**
 * What the agent has done: the current call (the latest call while a run goes on) over its runs, newest first, a page at a
 * time. The running or latest run is open until another is chosen; one run is open at a time. A run a reminder or another agent
 * started never reaches Ankur's thread, so this is where every run is seen.
 */
export function Activity({ agentId, connected, nameOf, onSelectAgent, now }: ActivityProps) {
  const list = useRunList(agentId, connected);
  const runs = useMemo(() => list.data?.pages.flatMap((page) => page.runs), [list.data]);
  const latest = runs?.[0];
  const running = latest?.outcome === "running" ? latest : undefined;
  const live = useRun(agentId, running?.id ?? null, connected);
  const current = live.data === undefined ? null : nowLine(live.data.entries);
  const [chosen, setChosen] = useState<{ id: string | null } | null>(null);
  const openId = chosen === null ? (latest?.id ?? null) : chosen.id;

  return (
    <InsetCard title="Runs">
      <AnimatePresence initial={false}>
        {current === null ? null : (
          <motion.div key="current" {...FADE} className="flex flex-col">
            <KeyValue label="Current call" hint={current.running ? `running ${formatRelative(current.at, now)}` : formatRelative(current.at, now)}>
              {current.target === "" ? current.name : `${current.name} ${current.target}`}
            </KeyValue>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex flex-col gap-1.5">
        {list.error !== null && runs !== undefined ? <StaleBanner text="Could not refresh the runs." onRetry={() => void list.refetch()} /> : null}
        {runs === undefined ? (
          list.error === null ? (
            <div className="flex flex-col gap-2 py-1" aria-label="Loading runs">
              <span className="sk h-10 w-full" />
              <span className="sk h-10 w-full" />
              <span className="sk h-10 w-full" />
            </div>
          ) : (
            <StateView kind="error" compact title="Could not read the runs" detail={list.error.message} onRetry={() => void list.refetch()} />
          )
        ) : runs.length === 0 ? (
          <StateView kind="empty" compact title="No runs yet" />
        ) : (
          <motion.div {...FADE} className="flex flex-col gap-1">
            {runs.map((run) => (
              <RunRow
                key={run.id}
                run={run}
                open={openId === run.id}
                onToggle={() => setChosen({ id: openId === run.id ? null : run.id })}
                nameOf={nameOf}
                onSelectAgent={onSelectAgent}
                now={now}
              />
            ))}
            {list.hasNextPage ? (
              <Button tone="quiet" size="md" className="self-center" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {list.isFetchingNextPage ? "Loading…" : "Load earlier"}
              </Button>
            ) : null}
          </motion.div>
        )}
      </div>
    </InsetCard>
  );
}

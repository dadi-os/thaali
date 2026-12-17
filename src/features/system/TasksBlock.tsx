import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../shared/api";
import type { NasTask } from "../../shared/api/nas";
import { Card } from "../../shared/ui/Card";
import { Pill } from "../../shared/ui/Button";
import { StateView } from "../../shared/states/ModuleState";
import { Skeleton } from "../../shared/ui/Skeleton";
import { TaskRow } from "../../shared/components/Task/TaskRow";
import { useConnection } from "../../shared/hooks/useConnection";
import { agentsQueryOptions } from "../../shared/hooks/useEvents";
import { useModuleState } from "../../shared/hooks/useModuleState";
import { failureProps } from "../../shared/lib/ux/moduleState";
import { POLL_MS } from "../../shared/lib/ux/poll";
import type { AgentTask } from "../../types/hath";
import { SectionLabel } from "./SectionLabel";
import { filterCounts, listedTasks, TASK_FILTERS, type TaskFilter } from "./taskList";

type TaskItemProps = {
  task: NasTask;
  /** Where the task is now, from its owner's session row in Hath. */
  current: string;
};

/** One helper task as a row; a click opens its live view. */
function TaskItem({ task, current }: TaskItemProps) {
  const row: AgentTask = { id: task.task, kind: task.kind, status: task.status, purpose: task.purpose, current, last_activity: task.last_activity };
  return <TaskRow task={row} owner={task.owner} showOwner question={task.state} />;
}

/**
 * Every browser run and terminal helper task Nas holds: a filter chip row (the states only terminals have show once one is in them), then one row per task with its owner, status,
 * purpose and where it is now; a click opens its live view. A browser run is working or finished; a terminal waiting on its agent is listed first.
 * Nas's list is refetched whenever it says its tasks changed.
 */
export function TasksBlock() {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const [filter, setFilter] = useState<TaskFilter>("All");

  const tasksQuery = useQuery({ queryKey: ["nas", "tasks"], queryFn: () => nas.listTasks(), enabled: connected, refetchInterval: POLL_MS });
  const agentsQuery = useQuery({ ...agentsQueryOptions, enabled: connected });
  const state = useModuleState(tasksQuery, (tasks) => tasks.length === 0);

  const currentOf = (id: string): string => {
    for (const agent of agentsQuery.data ?? []) {
      const row = agent.sessions.tasks.find((candidate) => candidate.id === id);
      if (row !== undefined) {
        return row.current;
      }
    }
    return "";
  };
  const tasks = state.kind === "ready" ? state.data : [];
  const counts = filterCounts(tasks);
  let body: ReactNode;
  switch (state.kind) {
    case "loading":
      body = (
        <div className="flex flex-col gap-3.5 p-3.5">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="flex items-center gap-2.5">
                <Skeleton width={160} height={14} />
                <Skeleton width={60} height={20} radius={10} style={{ marginLeft: "auto" }} />
              </div>
              <Skeleton width="70%" height={12} />
              <Skeleton width="40%" height={11} />
            </div>
          ))}
        </div>
      );
      break;
    case "offline":
      body = <StateView kind="offline" title="dadi is unreachable" detail="Waiting for the mesh to reconnect" />;
      break;
    case "module-offline":
    case "error":
      body = <StateView kind="error" title="Nas couldn’t list the tasks" {...failureProps(state.error)} detail="GET /tasks failed; the rest of this page is current." onRetry={() => void tasksQuery.refetch()} />;
      break;
    case "empty":
      body = <div className="px-4 py-5 text-[14px] text-ink-muted">None in flight. Runs appear here while an agent’s browser helper works in a tab, and stay after it finishes.</div>;
      break;
    case "ready":
      body = (
        <div className="flex flex-col p-1.5">
          {listedTasks(tasks, filter).map((task) => (
            <TaskItem key={task.task} task={task} current={currentOf(task.task)} />
          ))}
        </div>
      );
      break;
  }
  const waiting = counts.Waiting;
  return (
    <>
      <SectionLabel right={state.kind === "ready" ? <span className="text-[13px] text-ink-muted">{`${counts.All} · ${waiting} waiting on an agent`}</span> : null}>Tasks</SectionLabel>
      {state.kind === "ready" ? (
        <div className="flex flex-wrap items-center gap-2">
          {TASK_FILTERS.filter((name) => name === "All" || name === "Working" || counts[name] > 0).map((name) => (
            <Pill key={name} active={name === filter} count={counts[name]} onClick={() => setFilter(name)}>
              {name}
            </Pill>
          ))}
        </div>
      ) : null}
      <Card style={{ borderRadius: 16 }}>{body}</Card>
    </>
  );
}

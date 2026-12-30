import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hath, isMeshOnline, nas } from "../../../shared/api";
import type { AgentRecord, Reminder } from "../../../types/hath";
import { useConnection } from "../../../shared/hooks/useConnection";
import { AGENTS_QUERY_KEY, agentsQueryOptions, latestThreadQuery } from "../../../shared/hooks/useEvents";
import { openAgent } from "../../../contexts/chat";
import { patchOptimistic } from "../../../shared/lib/ux/optimistic";
import { getPresence, subscribePresence } from "../../../contexts/presence";
import { AgentSheetPanel, type SheetFeed } from "./Panel";
import type { LatestThreadFeed } from "./facts";
import type { SheetTask } from "./HelperTasks";

/** How often the sheet's relative words are measured again. */
const TICK_MS = 30_000;

/** What a query is showing as a {@link SheetFeed}: its data once read, nothing while it loads, or its error. */
function feedOf<T>(query: { data: T | undefined; error: Error | null }): SheetFeed<T> {
  if (query.error !== null) {
    return { kind: "error", message: query.error.message };
  }
  return query.data === undefined ? { kind: "loading" } : { kind: "ready", items: query.data };
}

export type AgentSheetProps = {
  agentId: string;
  /** Selects another agent, as the sheet's parent link and a run's opener do. */
  onSelect: (agentId: string) => void;
  /** Closes the surface the sheet is in; the sheet draws a close control when given. */
  onClose?: () => void;
};

/**
 * The sheet of one agent: it reads the agent from the agents list the page already holds, its reminders and the helper tasks
 * Nas holds, and hands the panel what it draws, with its newest thread page for Last active. Nothing is drawn until the agent is
 * in the list.
 */
export function AgentSheet({ agentId, onSelect, onClose }: AgentSheetProps) {
  const queryClient = useQueryClient();
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const presences = useSyncExternalStore(subscribePresence, getPresence);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const agents = useQuery({ ...agentsQueryOptions, enabled: connected });
  const reminders = useQuery({ queryKey: ["agent-reminders", agentId], queryFn: () => hath.listReminders(agentId).then((list) => list.reminders), enabled: connected });
  const detail = useQuery({ queryKey: ["agent", agentId], queryFn: () => hath.getAgent(agentId), enabled: connected });
  const latest = useQuery({ ...latestThreadQuery(agentId), enabled: connected });
  const tasks = useQuery({ queryKey: ["nas", "tasks"], queryFn: () => nas.listTasks(), enabled: connected });

  const listed = agents.data?.find((candidate) => candidate.id === agentId);
  if (listed === undefined) {
    return null;
  }
  const agent: AgentRecord = { ...listed, ...detail.data, presence: presences[agentId] ?? listed.presence };
  const parent = agents.data?.find((candidate) => candidate.id === agent.parent_agent_id && candidate.active) ?? null;
  const haltTask = async (taskId: string) => {
    await hath.haltSession(agentId, taskId);
    void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ["agent", agentId] });
    void queryClient.invalidateQueries({ queryKey: ["nas", "tasks"] });
  };
  /** Takes the reminder off the list at once, keeps it off over a read that lands meanwhile, and puts just it back if Hath refuses. */
  const cancelReminder = async (id: string) => {
    await patchOptimistic<Reminder[]>(queryClient, ["agent-reminders", agentId], (held) => held.filter((one) => one.id !== id), () => hath.cancelReminder(id));
  };
  const latestFeed: LatestThreadFeed = latest.error !== null ? { kind: "error" } : latest.data === undefined ? { kind: "loading" } : { kind: "ready", page: latest.data };
  const sheetTasks = agent.sessions.tasks.map((row): SheetTask => {
    const live = tasks.data?.find((candidate) => candidate.task === row.id);
    return { task: live === undefined ? row : { ...row, status: live.status }, question: live?.state ?? "" };
  });

  return (
    <AgentSheetPanel
      key={agentId}
      agent={agent}
      latest={latestFeed}
      tasks={sheetTasks}
      onHaltTask={haltTask}
      reminders={feedOf(reminders)}
      onCancelReminder={cancelReminder}
      parent={parent}
      onSelectAgent={onSelect}
      onOpenThread={() => openAgent(agentId)}
      onClose={onClose}
      now={now}
    />
  );
}

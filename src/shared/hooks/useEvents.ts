import { useEffect } from "react";
import { queryOptions, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { HATH_URL, hath, transport } from "../api";
import type { AgentRecord, HathEvent } from "../../types/hath";
import { nextThought, type HeldThought } from "../lib/thought";
import type { ConnectionState } from "../api/transport";
import { subscribeConnection } from "../../contexts/connection";
import {
  announceAgentMessage,
  applyThreadRead,
  countAgentMessage,
  ingestLiveMessage,
  isUserThreadMessage,
  removeConversation,
  seedConversations,
  setHistoryState,
  upsertConversation,
} from "../../contexts/chat";
import {
  clearRouterRuns,
  endRouterRun,
  hasLocalSend,
  queueLiveEvent,
  seedPresenceFromAgents,
  seedRouterRuns,
  startRouterRun,
} from "../../contexts/presence";
import { pushToast } from "../../contexts/toasts";
import { logLine } from "../lib/log";
import { notifyAgentMessage } from "../desktop/notify";
import { catalogueGap } from "../lib/agentIcon/catalogue";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
/**
 * A dropped stream toasts only once it has kept failing this long between retries (about half
 * a minute of drops) while the mesh itself is up; shorter blips, like a flaky Wi-Fi, are only
 * logged, and a mesh that is down is the offline pill's to say.
 */
const TOAST_AFTER_MS = 15_000;

/** React Query key of an agent's run list (`GET /agents/:id/runs`, every page). */
export const runsKey = (agentId: string) => ["agent-runs", agentId] as const;

/** React Query key of an agent's newest run (`GET /agents/:id/runs?limit=1`), its popover's Last active; read again when a run starts or ends. */
export const lastRunKey = (agentId: string) => ["agent-last-run", agentId] as const;

/** React Query key of one run (`GET /agents/:id/runs/:run_id`). */
export const runKey = (agentId: string, runId: string) => ["agent-run", agentId, runId] as const;

/** React Query key of what an agent's step in flight is thinking (Hath's `agent_thought`), by agent: set from events, never fetched. */
export const runThoughtKey = (agentId: string) => ["agent-run-thought", agentId] as const;

/** What an agent's step in flight is thinking: all of it so far (see `shared/lib/thought`), in the run it belongs to. */
export type RunThought = HeldThought & { runId: string };

/** How long a running run's refetch trails its events: at most one read of the run and the list per agent in this time. */
export const RUN_REFRESH_MS = 400;

/** React Query key for GET /agents. */
export const AGENTS_QUERY_KEY = ["agents"] as const;

/**
 * Keeps an agent's runs live from Hath's events. The running run and the run list are read again at most once per
 * {@link RUN_REFRESH_MS} per agent (trailing) on its `run_started`, `run_activity`, `agent_thought` and working
 * `agent_presence`. `agent_thought` keeps the step in flight's whole thinking (see {@link runThoughtKey}), started again for a
 * new run or step, and cleared when the run ends. Only observed queries refetch.
 */
export function runLive(queryClient: QueryClient): { handle: (event: HathEvent) => void; stop: () => void } {
  const due = new Map<string, ReturnType<typeof setTimeout>>();
  const refresh = (agentId: string, runId: string | null) => {
    if (due.has(agentId)) {
      return;
    }
    due.set(
      agentId,
      setTimeout(() => {
        due.delete(agentId);
        void queryClient.invalidateQueries({ queryKey: runsKey(agentId) });
        void queryClient.invalidateQueries({
          queryKey: ["agent-run", agentId],
          predicate: (query) => query.queryKey[2] === runId || (query.state.data as { run?: { outcome?: string } } | undefined)?.run?.outcome === "running",
        });
      }, RUN_REFRESH_MS),
    );
  };
  return {
    handle: (event) => {
      if (event.type === "agent_thought") {
        queryClient.setQueryData<RunThought | null>(runThoughtKey(event.agent_id), (held) => {
          const same = held !== undefined && held !== null && held.runId === event.run_id ? held : null;
          return { ...nextThought(same, event), runId: event.run_id };
        });
        refresh(event.agent_id, event.run_id);
      } else if (event.type === "run_started" || event.type === "run_activity") {
        refresh(event.agent_id, event.run_id);
      } else if (event.type === "agent_presence" && event.presence.state === "working") {
        refresh(event.agent_id, null);
      } else if (event.type === "run_ended") {
        queryClient.setQueryData<RunThought | null>(runThoughtKey(event.agent_id), (held) => (held?.runId === event.run_id ? null : (held ?? null)));
      }
    },
    stop: () => {
      for (const timer of due.values()) clearTimeout(timer);
      due.clear();
    },
  };
}

function isHathEvent(data: unknown): data is HathEvent {
  if (!data || typeof data !== "object") {
    return false;
  }
  const type = (data as { type?: unknown }).type;
  return (
    type === "message" ||
    type === "run_started" ||
    type === "run_ended" ||
    type === "run_activity" ||
    type === "router_started" ||
    type === "router_finished" ||
    type === "router_failed" ||
    type === "agent_spawned" ||
    type === "agent_modified" ||
    type === "agent_presence" ||
    type === "agent_thought" ||
    type === "thread_read" ||
    type === "schedules_changed" ||
    type === "sessions_changed"
  );
}

function agentNameFromCache(
  queryClient: QueryClient,
  agentId: string,
): string {
  const agents = queryClient.getQueryData<AgentRecord[]>(AGENTS_QUERY_KEY);
  return agents?.find((a) => a.id === agentId)?.name ?? agentId;
}

/**
 * Text to find a Hath log line by its message. Nas matches it against the raw JSON line,
 * where quotes, backslashes and newlines are escaped, so it stops before the first of them.
 */
function logSearchText(message: string): string {
  return message.split(/["\\\n]/)[0]!.trim();
}

let catalogueChecked = false;

/**
 * GET /icons, once per run: Hath serves the catalogue with its version, and a key or version this build's checked-in copy lacks means Hath
 * shipped before this app did (the contract ships a key to the clients first), so it is logged as an error. A failed read is logged and read again on the next connect.
 */
async function checkIconCatalogue(): Promise<void> {
  if (catalogueChecked) {
    return;
  }
  try {
    const served = await hath.listIcons();
    catalogueChecked = true;
    const { missing, newer } = catalogueGap(served);
    if (missing.length > 0 || newer) {
      logLine("error", `Hath serves icon catalogue v${served.version}; this build cannot draw: ${missing.join(", ") || "(no key, newer version)"}`, "agent_icon_catalogue_ahead");
    }
  } catch (err) {
    logLine("warn", err instanceof Error ? err.message : String(err), "agent_icon_catalogue_failed");
  }
}

/** GET /agents, seeding each agent's presence so it never reads older than the list a view shows. Every view's agents query reads through this. */
export async function fetchAgents(): Promise<AgentRecord[]> {
  const { agents } = await hath.listAgents();
  seedPresenceFromAgents(agents);
  return agents;
}

/**
 * The one way to observe the shared agents list: every `useQuery` of {@link AGENTS_QUERY_KEY} spreads these, adding
 * `enabled` (a view that only reads what others fetched passes `enabled: false`) and its own `select`. Never `skipToken`
 * on this key: the query fetches with the options of the observer built last, and query-core falls back to another
 * observer's queryFn only when that one is missing, not when it is `skipToken`, so one skipToken reader made every
 * invalidation of the agents (each agent event) reject with `Missing queryFn: '["agents"]'` and the open thread showed it.
 */
export const agentsQueryOptions = queryOptions({ queryKey: AGENTS_QUERY_KEY, queryFn: fetchAgents });

async function refetchAgents(queryClient: QueryClient): Promise<void> {
  queryClient.setQueryData(AGENTS_QUERY_KEY, await fetchAgents());
}

/** Seed conversation list from durable GET /threads. A failure is the rail's to show, with a retry. */
export async function hydrateHistory(): Promise<void> {
  setHistoryState("loading");
  try {
    const { threads } = await hath.listThreads();
    seedConversations(threads);
    setHistoryState("ready");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setHistoryState("error", message);
    logLine("error", message, "history_load_failed");
  }
}

/**
 * Subscribe to Hath SSE. The stream opens before the refetch so no event falls in the gap between them. Reconnects with backoff on drop, reopens (and so refetches) whenever the window becomes visible, and refetches
 * GET /agents plus GET /threads on reconnect (the stream has no replay), and refetches
 * agent schedules and the agent list (whose `sessions` move without any other event) when Hath says they changed,
 * and an agent's run list and the run a `run_started` or `run_ended` names; a running run (and the list) is read again,
 * trailing by {@link RUN_REFRESH_MS}, on its `run_activity`, `agent_thought` and working `agent_presence`, and the step's
 * whole thinking is kept (see {@link runThoughtKey}) until the run ends.
 * An agent → user message is counted unread (unless its chat is open in a visible window) and
 * toasted (unless its chat is open), a `thread_read` from any device takes Hath's count, and,
 * while the window is hidden or unfocused, raises a native notification. A failed run and
 * routing, and a dropped stream, toast as errors.
 */
export function useEvents(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    let generation = 0;
    let backoff = INITIAL_BACKOFF_MS;
    let stopStream: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unwatchStream: (() => void) | null = null;
    let wasActive = false;
    let prevConn: ConnectionState = transport.connectionState();

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const runs = runLive(queryClient);

    const teardownStream = () => {
      unwatchStream?.();
      unwatchStream = null;
      stopStream?.();
      stopStream = null;
    };

    const handleEvent = (data: unknown) => {
      if (!isHathEvent(data)) {
        return;
      }

      if (data.type === "message") {
        if (data.kind === "notice" || data.kind === "reminder" || !isUserThreadMessage(data.from_agent_id, data.to_agent_id)) {
          return;
        }

        void queryClient.invalidateQueries({ queryKey: ["agent-messages", data.agent_id] });

        ingestLiveMessage(data.agent_id, {
          seq: data.seq,
          from_user: data.from_agent_id === null,
          content: data.content,
          at: data.at,
        });
        upsertConversation({
          agent_id: data.agent_id,
          agent_name: agentNameFromCache(queryClient, data.agent_id),
          last_message: data.content,
          last_at: data.at,
          from_user: data.from_agent_id === null,
        });
        if (data.from_agent_id !== null) {
          const name = agentNameFromCache(queryClient, data.agent_id);
          countAgentMessage(data.agent_id, { windowVisible: document.visibilityState === "visible" });
          announceAgentMessage(data.agent_id, name, data.content);
          notifyAgentMessage(name, data.content).catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            logLine("error", message, "notification_failed");
            pushToast({ key: "notification_failed", tone: "error", title: "Notification failed", body: message });
          });
        }
        return;
      }

      if (data.type === "thread_read") {
        applyThreadRead(data.agent_id, data.read_seq, data.unread);
        return;
      }

      if (data.type === "schedules_changed") {
        void queryClient.invalidateQueries({ queryKey: ["agent-reminders"] });
        return;
      }

      if (data.type === "sessions_changed") {
        void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
        return;
      }

      if (data.type === "router_started") {
        startRouterRun(data.run_id);
        return;
      }

      if (data.type === "router_finished" || data.type === "router_failed") {
        endRouterRun(data.run_id);
        if (data.type === "router_failed" && !hasLocalSend()) {
          pushToast({
            key: "router_failed",
            tone: "error",
            title: "Dadi could not route that",
            body: data.message,
            target: { kind: "logs", service: "hath", q: logSearchText(data.message), at: data.at },
          });
        }
        return;
      }

      if (data.type === "agent_presence") {
        queueLiveEvent(data);
        runs.handle(data);
        return;
      }

      if (data.type === "agent_thought" || data.type === "run_activity") {
        runs.handle(data);
        return;
      }

      if (data.type === "run_started" || data.type === "run_ended") {
        void queryClient.invalidateQueries({ queryKey: runKey(data.agent_id, data.run_id) });
        // A run is when an agent sets or uses up its reminders: read them again besides `schedules_changed`.
        void queryClient.invalidateQueries({ queryKey: ["agent-reminders", data.agent_id] });
        runs.handle(data);
        void queryClient.invalidateQueries({ queryKey: runsKey(data.agent_id) });
        void queryClient.invalidateQueries({ queryKey: lastRunKey(data.agent_id) });
        void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
        if (data.type === "run_ended" && data.outcome === "failed") {
          pushToast({
            key: `run_failed:${data.agent_id}`,
            tone: "error",
            title: `${agentNameFromCache(queryClient, data.agent_id)} stopped on an error`,
            body: "Its run failed; the run's timeline has the reason.",
            target: { kind: "logs", service: "hath", q: "run", at: data.at },
          });
        }
        return;
      }

      if (data.type === "agent_modified" && !data.active) {
        removeConversation(data.agent_id);
      }
      if (data.type === "agent_spawned" || data.type === "agent_modified") {
        void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
        void queryClient.invalidateQueries({
          queryKey: ["agent", data.agent_id],
        });
        if (data.type === "agent_spawned" && data.parent_agent_id !== null) {
          void queryClient.invalidateQueries({
            queryKey: ["agent", data.parent_agent_id],
          });
        }
      }
    };

    /** Log why the stream dropped with the backoff, then reopen after it (doubling up to MAX_BACKOFF_MS). */
    const scheduleReconnect = (gen: number, code: string, reason: string) => {
      clearTimer();
      const delay = backoff;
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      logLine("warn", `${reason}; retrying in ${delay}ms`, code);
      if (delay >= TOAST_AFTER_MS && transport.connectionState() === "connected") {
        pushToast({
          key: "events_stream",
          tone: "error",
          title: "Live updates dropped",
          body: `${reason}; retrying in ${Math.round(delay / 1000)}s`,
          target: { kind: "logs", service: "hath", q: "", at: new Date().toISOString() },
        });
      }
      timer = setTimeout(() => {
        if (gen !== generation || !transport.isActive()) {
          return;
        }
        void open(gen);
      }, delay);
    };

    const open = async (gen: number) => {
      if (gen !== generation || !transport.isActive()) {
        return;
      }

      teardownStream();
      stopStream = transport.stream({
        baseUrl: HATH_URL,
        path: "/events",
        onEvent: handleEvent,
        onClose: () => {
          if (gen !== generation || !transport.isActive()) {
            return;
          }
          teardownStream();
          scheduleReconnect(gen, "events_stream_closed", "event stream closed");
        },
      });

      try {
        await refetchAgents(queryClient);
        seedRouterRuns((await hath.getRouter()).running.map((run) => run.run_id));
        if (gen !== generation) {
          return;
        }
        backoff = INITIAL_BACKOFF_MS;
      } catch (err: unknown) {
        teardownStream();
        scheduleReconnect(gen, "events_open_failed", err instanceof Error ? err.message : String(err));
        return;
      }
      void hydrateHistory();
      void checkIconCatalogue();

      unwatchStream = transport.onConnectionChange((state) => {
        if (gen !== generation) {
          return;
        }
        const prev = prevConn;
        prevConn = state;
        if (state === "reconnecting") {
          teardownStream();
          return;
        }
        if (
          state === "connected" &&
          prev === "reconnecting" &&
          transport.isActive()
        ) {
          teardownStream();
          clearTimer();
          backoff = INITIAL_BACKOFF_MS;
          void open(gen);
          return;
        }
        if (state === "disconnected") {
          teardownStream();
        }
      });
    };

    const onConnection = () => {
      const active = transport.isActive();
      if (active && !wasActive) {
        wasActive = true;
        generation += 1;
        backoff = INITIAL_BACKOFF_MS;
        prevConn = transport.connectionState();
        void open(generation);
        return;
      }
      if (!active && wasActive) {
        wasActive = false;
        generation += 1;
        clearTimer();
        teardownStream();
        clearRouterRuns();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState !== "visible" || !transport.isActive()) {
        return;
      }
      generation += 1;
      clearTimer();
      backoff = INITIAL_BACKOFF_MS;
      void open(generation);
    };

    const unsub = subscribeConnection(onConnection);
    document.addEventListener("visibilitychange", onVisibility);
    onConnection();

    return () => {
      generation += 1;
      unsub();
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimer();
      teardownStream();
      runs.stop();
    };
  }, [queryClient]);
}

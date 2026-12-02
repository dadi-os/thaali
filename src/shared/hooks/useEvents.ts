import { useEffect } from "react";
import { queryOptions, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { HATH_URL, hath, transport } from "../api";
import type { AgentRecord, HathEvent, ThreadPage, WorkBlock } from "../../types/hath";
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

/** React Query key of an agent's thread (`GET /agents/:id/thread`, every page loaded). */
export const threadKey = (agentId: string) => ["agent-thread", agentId] as const;

/** React Query key of an agent's newest thread item page with one message (`GET /agents/:id/thread?limit=1`): its popover's Last active, and how a failed block is noticed. */
export const latestThreadKey = (agentId: string) => ["agent-thread-latest", agentId] as const;

/** React Query key of one work block's entries (`GET /agents/:id/work/:work_id`, every page loaded). */
export const workKey = (agentId: string, workId: string) => ["agent-work", agentId, workId] as const;

/** React Query key of what an agent's model call in flight is thinking (Hath's `agent_thought`, seeded from `/work`'s `in_flight`): set, never fetched. */
export const thoughtKey = (agentId: string) => ["agent-thought", agentId] as const;

/** React Query key for GET /agents. */
export const AGENTS_QUERY_KEY = ["agents"] as const;

/** The newest thread page with one message, as {@link latestThreadKey} holds it. */
export function latestThreadQuery(agentId: string) {
  return queryOptions({ queryKey: latestThreadKey(agentId), queryFn: () => hath.getThread(agentId, { limit: 1 }) });
}

/** The block the agent is working in, on a thread page; null when it is idle there. */
function runningBlock(page: ThreadPage | undefined): WorkBlock | null {
  return page?.items.find((item): item is WorkBlock => item.type === "work" && item.running) ?? null;
}

/**
 * Keeps an agent's work live from Hath's events (docs/thread-api.md). `agent_thought` updates the held thought of the model call
 * in flight. `work_changed` reads the thread and the open blocks again, and the newest page with one message: when the block
 * that was running there has ended failed, it toasts. Only observed queries refetch.
 */
export function workLive(queryClient: QueryClient): { handle: (event: HathEvent) => void } {
  return {
    handle: (event) => {
      if (event.type === "agent_thought") {
        queryClient.setQueryData<HeldThought | null>(thoughtKey(event.agent_id), (held) => nextThought(held ?? null, event));
        return;
      }
      if (event.type !== "work_changed") {
        return;
      }
      const agentId = event.agent_id;
      void queryClient.invalidateQueries({ queryKey: threadKey(agentId) });
      void queryClient.invalidateQueries({ queryKey: ["agent-work", agentId] });
      void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
      // Work is when an agent sets or uses up its reminders: read them again besides `schedules_changed`.
      void queryClient.invalidateQueries({ queryKey: ["agent-reminders", agentId] });
      const was = runningBlock(queryClient.getQueryData<ThreadPage>(latestThreadKey(agentId)));
      void queryClient.fetchQuery({ ...latestThreadQuery(agentId), staleTime: 0 }).then(
        (page) => {
          const now = page.items.find((item): item is WorkBlock => item.type === "work" && item.id === was?.id);
          if (was !== null && now !== undefined && !now.running && now.failed) {
            pushToast({
              key: `work_failed:${agentId}`,
              tone: "error",
              title: `${agentNameFromCache(queryClient, agentId)} stopped on an error`,
              body: "Its work failed; its thread shows where.",
              target: { kind: "logs", service: "hath", q: agentId, at: event.at },
            });
          }
        },
        (error: unknown) => logLine("warn", `latest thread read failed for ${agentId}: ${error instanceof Error ? error.message : String(error)}`, "thread_latest_failed"),
      );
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
    type === "work_changed" ||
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
 * and an agent's thread and open work on `work_changed` (see {@link workLive}), with the thinking of its model call in flight
 * kept from `agent_thought`.
 * An agent → user message is counted unread (unless its chat is open in a visible window) and
 * toasted (unless its chat is open), a `thread_read` from any device takes Hath's count, and,
 * while the window is hidden or unfocused, raises a native notification. Failed work and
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

    const work = workLive(queryClient);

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
        void queryClient.invalidateQueries({ queryKey: threadKey(data.agent_id) });
        void queryClient.invalidateQueries({ queryKey: latestThreadKey(data.agent_id) });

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
        return;
      }

      if (data.type === "agent_thought" || data.type === "work_changed") {
        work.handle(data);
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
    };
  }, [queryClient]);
}

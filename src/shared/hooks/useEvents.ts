import { useEffect } from "react";
import { queryOptions, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { HATH_URL, hath, transport } from "../api";
import { type AgentRecord, type HathEvent, type HathNotification } from "../../types/hath";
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
  hasLocalSend,
  queueLiveEvent,
  seedPresenceFromAgents,
  setRouting,
} from "../../contexts/presence";
import { pushToast } from "../../contexts/toasts";
import { clearWarning, setWarning } from "../../contexts/health";
import { windowFocused } from "../desktop/focus";
import { raiseNative } from "../desktop/toastDelivery";
import { logLine } from "../lib/log";
import { notifyAgentMessage } from "../desktop/notify";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
/**
 * A dropped stream toasts only once it has kept failing this long between retries (about half
 * a minute of drops) while the mesh itself is up; shorter blips, like a flaky Wi-Fi, are only
 * logged, and a mesh that is down is the offline pill's to say.
 */
const TOAST_AFTER_MS = 15_000;

/** React Query key of an agent's thread: the pages of `GET /agents/:id/thread` loaded, merged (see `useThread`). */
export const threadKey = (agentId: string) => ["agent-thread", agentId] as const;

/** React Query key of an agent's newest thread item page with one message (`GET /agents/:id/thread?limit=1`): its popover's Last active, and how a failed block is noticed. */
export const latestThreadKey = (agentId: string) => ["agent-thread-latest", agentId] as const;

/** React Query key of what an agent's model call in flight is thinking (Hath's `agent_thought`, seeded from the running block's `in_flight`): set, never fetched. */
export const thoughtKey = (agentId: string) => ["agent-thought", agentId] as const;

/** React Query key for GET /agents. */
export const AGENTS_QUERY_KEY = ["agents"] as const;

/** The newest thread page with one unit, as {@link latestThreadKey} holds it: the work block summary covers all of its work, so it tells when the agent last worked. */
export function latestThreadQuery(agentId: string) {
  return queryOptions({ queryKey: latestThreadKey(agentId), queryFn: () => hath.getThread(agentId, { limit: 1 }) });
}

/**
 * Keeps an agent's work live from Hath's events (docs/thread-api.md). `agent_thought` updates the held thought of the model call
 * in flight. `work_changed` reads the thread again. Only observed queries refetch.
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
      void queryClient.invalidateQueries({ queryKey: latestThreadKey(agentId) });
      void queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
      // Work is when an agent sets or uses up its reminders: read them again besides `schedules_changed`.
      void queryClient.invalidateQueries({ queryKey: ["agent-reminders", agentId] });
    },
  };
}

/**
 * Deliver a notification Hath raised. A message's toast already came with the message, so it only notifies natively, while the
 * window is not focused. The rest toast, and the toast delivery notifies for the ones that arrive unseen.
 */
export function announceNotification(queryClient: QueryClient, raised: HathNotification): void {
  // BRIDGE: a Hath without notification kinds sends only agent messages and names none; delete once the box runs the newer one.
  const event = (raised as { kind?: string }).kind === undefined ? ({ ...raised, kind: "message" } as HathNotification) : raised;
  switch (event.kind) {
    case "message":
      if (!windowFocused()) {
        raiseNative(notifyAgentMessage(event.id, agentNameFromCache(queryClient, event.agent_id), event.text));
      }
      return;
    case "agent_error":
      pushToast({ key: event.id, tone: "error", module: "hath", title: `${agentNameFromCache(queryClient, event.agent_id)} stopped on an error`, body: event.text, target: { kind: "chat", agentId: event.agent_id } });
      return;
    case "route_failed":
      // The window that sent it says so where the words were typed.
      if (!hasLocalSend()) {
        pushToast({ key: event.id, tone: "error", module: "dadi", title: event.title, body: event.text, target: { kind: "router" } });
      }
      return;
    case "plan_soon":
      pushToast({ key: event.id, tone: "info", module: "planner", title: event.title, body: event.text, target: { kind: "planner" } });
      return;
  }
}

function isHathEvent(data: unknown): data is HathEvent {
  if (!data || typeof data !== "object") {
    return false;
  }
  const type = (data as { type?: unknown }).type;
  return (
    type === "message" ||
    type === "notification" ||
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
 * and an agent's thread on `work_changed` (see {@link workLive}), with the thinking of its model call in flight
 * kept from `agent_thought`.
 * An agent → user message is counted unread (unless its chat is open in a visible window) and
 * toasted (unless its chat is open or the window is unfocused), a `thread_read` from any device takes Hath's count, and,
 * and a Hath `notification` event is delivered by {@link announceNotification} (Hath decides what qualifies). A stream that keeps dropping lights a warning.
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

    /** Offline: the reconnecting light says so, and this stream's has nothing to add. */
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
        if ((data.kind !== undefined && data.kind !== "message" && data.kind !== "utterance") || !isUserThreadMessage(data.from_agent_id, data.to_agent_id)) {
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
          // Unfocused, Hath's notification event is what tells him.
          if (windowFocused()) {
            announceAgentMessage(data.agent_id, name, data.content);
          }
        }
        return;
      }

      if (data.type === "notification") {
        announceNotification(queryClient, data);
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
        setRouting(true);
        return;
      }

      if (data.type === "router_finished" || data.type === "router_failed") {
        setRouting(false);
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
        setWarning({
          key: "stream:hath",
          tone: "error",
          module: "hath",
          label: "Hath not live",
          detail: `${reason}; retrying in ${Math.round(delay / 1000)}s`,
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
        onOpen: () => clearWarning("stream:hath"),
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
        setRouting((await hath.getRouter()).routing);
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
        setRouting(false);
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

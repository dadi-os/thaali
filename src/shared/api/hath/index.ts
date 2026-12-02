import type { Transport } from "../transport";
import type {
  AgentDetail,
  AgentIconCatalogue,
  AgentRecord,
  AgentTask,
  HathHealth,
  DurableMessage,
  LogEvent,
  LogRecord,
  PostRouterResponse,
  RouterState,
  PostMessageResponse,
  ReminderList,
  StopResult,
  ThreadReadMark,
  ThreadSummary,
  ThreadPage,
  WorkPage,
} from "../../../types/hath";

/**
 * Hath HTTP client — agents, messages, the thread and its work, reminders, and logs over the given transport.
 * Paths live here; callers pass only domain args.
 */
export function createHathClient(transport: Transport, baseUrl: string) {
  return {
    /** GET /health — process liveness (`started_at` is identity only, not chat epoch). */
    getHealth(): Promise<HathHealth> {
      return transport.request({
        baseUrl,
        path: "/health",
        method: "GET",
      });
    },

    /** GET /icons — the agent icon catalogue: its version and every key. */
    listIcons(): Promise<AgentIconCatalogue> {
      return transport.request({
        baseUrl,
        path: "/icons",
        method: "GET",
      });
    },

    /** GET /threads — human↔agent conversation summaries. */
    listThreads(): Promise<{ threads: ThreadSummary[] }> {
      return transport.request({
        baseUrl,
        path: "/threads",
        method: "GET",
      });
    },

    /** GET /agents/:id/messages — durable human-thread history. */
    listMessages(
      agentId: string,
      query?: { since_seq?: number; limit?: number },
    ): Promise<{ messages: DurableMessage[] }> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/messages${messagesQuery(query)}`,
        method: "GET",
      });
    },

    /** POST /agents/:id/read — mark the thread read through `seq`; the mark only moves forward. */
    markThreadRead(agentId: string, seq: number): Promise<ThreadReadMark> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/read`,
        method: "POST",
        body: { seq },
      });
    },

    /** POST /messages — human → agent. */
    postMessage(body: {
      to_agent_id: string;
      content: string;
    }): Promise<PostMessageResponse> {
      return transport.request({
        baseUrl,
        path: "/messages",
        method: "POST",
        body,
      });
    },

    /** GET /router — the router runs in flight, for a device that connects mid-run (the event stream has no replay). */
    getRouter(): Promise<RouterState> {
      return transport.request({
        baseUrl,
        path: "/router",
        method: "GET",
      });
    },

    /** POST /router — speak to the router, not an agent. */
    postRouter(body: {
      content: string;
    }): Promise<PostRouterResponse> {
      return transport.request({
        baseUrl,
        path: "/router",
        method: "POST",
        body,
      });
    },

    /** GET /agents — flat roster of agents (no Dadi row). */
    listAgents(): Promise<{ agents: AgentRecord[] }> {
      return transport.request({
        baseUrl,
        path: "/agents",
        method: "GET",
      });
    },

    /** GET /agents/:id — detail with children. */
    getAgent(id: string): Promise<AgentDetail> {
      return transport.request({
        baseUrl,
        path: `/agents/${id}`,
        method: "GET",
      });
    },

    /** GET /agents/:id/logs — activity rows, with an optional event filter and limit. */
    getAgentLogs(
      id: string,
      query?: { event?: LogEvent; limit?: number },
    ): Promise<{ logs: LogRecord[] }> {
      return transport.request({
        baseUrl,
        path: `/agents/${id}/logs${toQuery(query)}`,
        method: "GET",
      });
    },

    /**
     * GET /agents/:id/thread — a page of the agent's thread: messages between Ankur and the agent, and the work blocks between
     * them, oldest first; with no `before` the newest page, ending with the trailing block. `limit` counts thread messages.
     */
    getThread(agentId: string, query?: { limit?: number; before?: string }): Promise<ThreadPage> {
      const params = new URLSearchParams();
      if (query?.limit !== undefined) {
        params.set("limit", String(query.limit));
      }
      if (query?.before !== undefined) {
        params.set("before", query.before);
      }
      const search = params.toString();
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/thread${search === "" ? "" : `?${search}`}`,
        method: "GET",
      });
    },

    /** GET /agents/:id/work/:work_id — a work block's newest entries before the `before` ord, and the model call in flight while it runs. */
    getWork(agentId: string, workId: string, query?: { limit?: number; before?: number }): Promise<WorkPage> {
      const params = new URLSearchParams();
      if (query?.limit !== undefined) {
        params.set("limit", String(query.limit));
      }
      if (query?.before !== undefined) {
        params.set("before", String(query.before));
      }
      const search = params.toString();
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/work/${encodeURIComponent(workId)}${search === "" ? "" : `?${search}`}`,
        method: "GET",
      });
    },

    /** GET /agents/:id/logs/:log_id — one raw log row, for a tool result the run cut short. */
    getLog(agentId: string, logId: string): Promise<{ log: LogRecord }> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/logs/${logId}`,
        method: "GET",
      });
    },

    /** POST /agents/:id/sessions/:task_id/halt — stops a helper task; `taskId` is the full `task/<kind>/<id>` address. */
    haltSession(agentId: string, taskId: string): Promise<{ task: AgentTask }> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/sessions/${encodeURIComponent(taskId)}/halt`,
        method: "POST",
      });
    },

    /** POST /agents/:id/stop — Ankur's stop: ends the run, drops its queued runs and halts its helper tasks; it stays stopped until something new is addressed to it. */
    stopAgent(agentId: string): Promise<StopResult> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/stop`,
        method: "POST",
      });
    },

    /** GET /agents/:id/reminders — the agent's reminders, one-shot and repeating, active and ended, next run first. */
    listReminders(agentId: string): Promise<ReminderList> {
      return transport.request({
        baseUrl,
        path: `/agents/${agentId}/reminders`,
        method: "GET",
      });
    },

    /** DELETE /reminders/:id — cancel a reminder as Ankur (a repeating one stops repeating). There is no edit: a change is a message to the agent. */
    cancelReminder(id: string): Promise<unknown> {
      return transport.request({
        baseUrl,
        path: `/reminders/${id}`,
        method: "DELETE",
      });
    },

    /** GET /logs — cross-agent log query. */
    getLogs(query?: {
      event?: LogEvent;
      limit?: number;
    }): Promise<{ logs: LogRecord[] }> {
      return transport.request({
        baseUrl,
        path: `/logs${toQuery(query)}`,
        method: "GET",
      });
    },

    /** POST /devices/presence — heartbeat for this mesh node. */
    postPresence(body: {
      node_name: string;
      platform: string;
      app_version: string;
    }): Promise<{
      node_name: string;
      platform: string;
      app_version: string;
      at: string;
    }> {
      return transport.request({
        baseUrl,
        path: "/devices/presence",
        method: "POST",
        body,
      });
    },

    /** POST /devices/commands/:id/result — complete a reverse-RPC command. */
    postCommandResult(
      commandId: string,
      body:
        | { ok: true; result: unknown }
        | { ok: false; error: { type: string; message: string } },
    ): Promise<{ accepted: true }> {
      return transport.request({
        baseUrl,
        path: `/devices/commands/${encodeURIComponent(commandId)}/result`,
        method: "POST",
        body,
      });
    },
  };
}

/** Hath client shape returned by {@link createHathClient}. */
export type HathClient = ReturnType<typeof createHathClient>;

function toQuery(query?: { event?: LogEvent; limit?: number }): string {
  if (!query) {
    return "";
  }
  const params = new URLSearchParams();
  if (query.event !== undefined) {
    params.set("event", query.event);
  }
  if (query.limit !== undefined) {
    params.set("limit", String(query.limit));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

function messagesQuery(query?: { since_seq?: number; limit?: number }): string {
  if (!query) {
    return "";
  }
  const params = new URLSearchParams();
  if (query.since_seq !== undefined) {
    params.set("since_seq", String(query.since_seq));
  }
  if (query.limit !== undefined) {
    params.set("limit", String(query.limit));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

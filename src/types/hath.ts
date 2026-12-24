/**
 * Agent log event kinds from Hath. `response` is one model call's output,
 * blocks in order (thinking, text, tool_use), logged before its tools run;
 * `tool_result` carries the tool's name and outcome. Speech lives in messages, not logs.
 */
export type LogEvent = "response" | "tool_result";

/** What hath tells an agent as a fact: a helper's result, an async tool's result, a wait that timed out, work that stopped (its reason is the content). */
export type ReportKind = "helper_result" | "tool_result" | "watch" | "failure";

/**
 * A message's kind: `utterance` is the router's, `reminder` a reminder firing and a {@link ReportKind} hath's own word (messages
 * from the agent to itself, or from a failed agent to the one waiting on it; never in Ankur's thread).
 */
export type MessageKind = "message" | "utterance" | "reminder" | ReportKind;

/** Whether a message kind is one of hath's own reports. */
export function isReport(kind: MessageKind | undefined): kind is ReportKind {
  return kind === "helper_result" || kind === "tool_result" || kind === "watch" || kind === "failure";
}

/** Response from Hath POST /messages. */
export type PostMessageResponse = {
  to_agent_id: string;
  content: string;
  seq: number;
  created_at: string;
};

/** One human↔agent conversation summary from GET /threads. */
export type ThreadSummary = {
  agent_id: string;
  agent_name: string;
  last_message: string;
  last_at: string;
  from_user: boolean;
  /** The agent's messages to you after `read_seq`; hath's reports are not counted. */
  unread: number;
  /** The last message seq read in this thread on any device; null until one is read. */
  read_seq: number | null;
};

/** POST /agents/:id/read — where the thread's read mark now stands. */
export type ThreadReadMark = {
  agent_id: string;
  read_seq: number;
  unread: number;
};

/** One durable human-thread message from GET /agents/:id/messages. */
export type DurableMessage = {
  id: string;
  seq: number;
  from_agent_id: string | null;
  to_agent_id: string | null;
  content: string;
  /** A report kind is hath's word to an agent; it belongs to the agent's work, not to the human thread. */
  kind?: MessageKind;
  created_at: string;
};

/** One message the router sent to an agent as the user. */
export type RoutedMessage = {
  to_agent_id: string;
  content: string;
  seq: number;
  created_at: string;
};

/** Response from Hath POST /router: every message it sent, in order (may be empty). */
export type PostRouterResponse = {
  messages: RoutedMessage[];
};

/** Response from Hath GET /router: whether the router is routing an utterance now. */
export type RouterState = {
  routing: boolean;
};

/** A helper task's state in Nas. A browser run is `working` and then `finished`; a terminal task is `paused` while its owner drives it, `idle` or `asleep` between steers, `asking` its agent, and `stopped` once Ankur or Hath halted it. */
export type TaskStatus = "working" | "finished" | "paused" | "idle" | "asking" | "asleep" | "stopped";

/** One browser or terminal task in Nas that an agent owns or last steered. */
export type AgentTask = {
  /** The task's address, such as `task/browser/3`. */
  id: string;
  kind: "browser" | "terminal";
  status: TaskStatus;
  purpose: string;
  /** The page a browser is on, or the directory and files a terminal has touched. */
  current: string;
  /** ISO time of the task's last activity. */
  last_activity: string;
};

/** The helper tasks an agent owns or last steered, most recently active first. */
export type AgentSessions = {
  tasks: AgentTask[];
};

/** What an agent waits on (`running.waiting_on`): the addresses it watches, since when, and when the watch next wakes it. */
export type AgentWaiting = {
  targets: string[];
  since: string;
  wakes_by: string;
};

/** `running` on an agent row: whether it has a run in progress, and what it waits on. What it is doing now is its {@link AgentPresence}. */
export type AgentRunning = {
  working: boolean;
  waiting_on: AgentWaiting | null;
};

/** What an agent is doing, as Hath derives it (working, then waiting, else idle); no client re-derives it. */
export type PresenceState = "working" | "waiting" | "idle";

/** One thing a waiting agent waits on: another agent, or a helper task with what Nas says of it now. */
export type PresenceTarget =
  | { kind: "agent"; agent_id: string }
  | {
      kind: "helper";
      /** The task's address, such as `task/browser/3f2a`. */
      task: string;
      helper: "browser" | "terminal";
      /** Null when Nas no longer lists the task. */
      status: TaskStatus | null;
      /** The host of the page in front, for a browser; null when there is none. */
      host: string | null;
    };

/** `presence` on every agent record: the one source of what an agent is doing. */
export type AgentPresence = {
  state: PresenceState;
  /** One short sentence (`Reading piazza.com`, `Waiting on a browser helper (piazza.com)`), never model-written; null when idle or before its work's first call. */
  activity: string | null;
  /** What it waits on, in the watch's order; empty unless waiting. */
  waiting_on: PresenceTarget[];
  /** When it entered `state`; null when idle. */
  since: string | null;
};

/** Flat agent row from GET /agents. */
export type AgentRecord = {
  id: string;
  name: string;
  system_prompt: string;
  /** The agent's directory entry; null until it sets one. */
  description: string | null;
  parent_agent_id: string | null;
  active: boolean;
  running: AgentRunning;
  presence: AgentPresence;
  sessions: AgentSessions;
  created_at: string;
  updated_at: string;
};

/** Agent detail including children. */
export type AgentDetail = AgentRecord & {
  children: AgentRecord[];
};

/** The weekdays a reminder can repeat on. */
export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** How a reminder repeats: at set local times (several share one note), on some weekdays, or every so many minutes, for a number of runs or on. */
export type Recurrence = {
  kind: "daily" | "weekly" | "interval";
  /** `HH:MM` set times in the box's zone, sorted; null for an interval. */
  at_local: string[] | null;
  /** The weekdays it runs on; null is every day. */
  days: Weekday[] | null;
  /** The interval's length; null for set times. */
  every_minutes: number | null;
  /** How many runs before it ends; null runs on. */
  max_runs: number | null;
  /** The instant the cadence ends: it goes inactive once its next run would pass this; null runs on. */
  until?: string | null;
};

/**
 * An agent's own later run, one-shot or repeating (GET /agents/:id/reminders): what to do (`note`), when next, and how it
 * repeats. Only its agent sets or changes it; Ankur may cancel it.
 */
export type Reminder = {
  id: string;
  agent_id: string;
  /** Its handle, when the agent gave one. */
  title: string | null;
  note: string;
  next_run_at: string;
  /** Null for a one-shot. */
  recurrence: Recurrence | null;
  /** How many times it has fired. */
  runs: number;
  last_run_at: string | null;
  active: boolean;
  created_at: string;
};

/** GET /agents/:id/reminders: active and ended, next run first. */
export type ReminderList = { reminders: Reminder[] };


/** POST /agents/:id/stop: Ankur's hard stop. */
export type StopResult = {
  /** The helper tasks halted. */
  stopped_tasks: string[];
  /** The helpers Hath could not halt; the only field the client shows. */
  halt_failed: { task: string; error: string }[];
};


/** One agent log row from Hath. */
export type LogRecord = {
  id: string;
  agent_id: string;
  event: LogEvent;
  payload: Record<string, unknown>;
  created_at: string;
};

/** Model usage summed over a work block's model turns; `calls` is how many. */
export type WorkUsage = {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_write: number;
  cache_read: number;
};

/** A message as the thread and work routes return it. */
export type ThreadMessage = {
  id: string;
  seq: number;
  kind: MessageKind;
  from_agent_id: string | null;
  to_agent_id: string | null;
  content: string;
  created_at: string;
  /** A reminder firing's plain title, when Hath sends one; absent or null otherwise. */
  reminder_title?: string | null;
};

/**
 * Everything the agent did between two adjacent thread messages, grouped by Hath (docs/thread-api.md): one "Worked for" block with its
 * entries inline. The summary (`from_at` through `failed`) covers the whole block; `entries` are only those on the page it came on.
 */
export type WorkBlock = {
  type: "work";
  /** `work-<seq>` of the thread message it follows, or `work-start` for work before the first; stable as the block grows. */
  id: string;
  from_at: string;
  /** Null while it runs. */
  to_at: string | null;
  /** Time spent working; the gaps between stretches are left out. */
  active_ms: number;
  /** Tool calls made, `yield` left out. */
  tool_calls: number;
  usage: WorkUsage;
  /** The agent is working in this block now; true on at most one. */
  running: boolean;
  /** The block's newest entry is a failure. */
  failed: boolean;
  /** The block's entries on this page, oldest first. */
  entries: WorkEntry[];
  /** The model call the agent has out, on the running block; null otherwise. */
  in_flight: WorkInFlight | null;
};

/** One item of an agent's thread: a message between Ankur and the agent, or the work between two of them. */
export type ThreadItem = { type: "message"; message: ThreadMessage } | WorkBlock;

/** Response of GET /agents/:id/thread: the newest `limit` units older than `before`, oldest first; `next_before` is the opaque cursor of the older page, null on the oldest. */
export type ThreadPage = { items: ThreadItem[]; next_before: string | null };

/** A tool call's result; `content` is cut to the server cap when `truncated`, and `chars` is the full length. */
export type WorkToolResult = { content: string; is_error: boolean; truncated: boolean; chars: number };

/** One tool call of a turn (`yield` never appears), paired with its result; `log_id` and `result` are both null while the call is in flight. */
export type WorkToolCall = {
  id: string;
  name: string;
  input: unknown;
  log_id: string | null;
  result: WorkToolResult | null;
};

/**
 * One entry of a work block, ordered by `ord` (from 0, oldest first): a model turn, something that reached the agent and is not a
 * thread message (another agent's message, a reminder firing, one of Hath's reports), which the client reads but never draws, or a failure.
 */
export type WorkEntry =
  | {
      ord: number;
      at: string;
      type: "turn";
      usage: { input_tokens: number; output_tokens: number; cache_write: number; cache_read: number };
      thinking: string | null;
      text: string | null;
      calls: WorkToolCall[];
    }
  | { ord: number; at: string; type: "message"; message: ThreadMessage }
  | { ord: number; at: string; type: "failure" }
  /** Set by this app, never by Hath, for an entry it cannot read (a newer type): drawn as a quiet "not supported" row. */
  | { ord: number; at: string; type: "unsupported"; what: string };

/** The model call a running block has out: all of its summarized thinking so far. */
export type WorkInFlight = { step: number; thinking: string; started_at: string };

/** GET /health — process liveness. `started_at` is process identity, not a chat epoch. */
export type HathHealth = {
  status: string;
  /** ISO time this Hath process started. */
  started_at: string;
};

/** A notification as Hath sends it: `id` names what it is about, `text` is plain. A `message` is titled with its agent's name. */
export type HathNotification = { type: "notification"; id: string; text: string; at: string } & (
  | { kind: "message"; agent_id: string; seq: number }
  | { kind: "agent_error"; agent_id: string; title: string }
  | { kind: "route_failed"; title: string }
  | { kind: "plan_soon"; plan_id: string; starts_at: string; title: string }
);

/** Hath SSE event envelope. */
export type HathEvent =
  | {
      type: "message";
      agent_id: string;
      from_agent_id: string | null;
      to_agent_id: string | null;
      content: string;
      seq: number;
      /** A report kind for hath's word, `reminder` for a reminder firing (the agent to itself); absent on a message someone wrote. */
      kind?: MessageKind;
      at: string;
    }
  /** The agent's work changed (a turn or tool result written, something reached it, work began or went idle): refetch its newest thread page and an open block. At most once a second while it works. */
  | { type: "work_changed"; agent_id: string; at: string }
  /** Something Hath says is worth notifying: an agent's message, an agent's work failing, something said that was not routed, a plan about to start. */
  | HathNotification
  | { type: "thread_read"; agent_id: string; read_seq: number; unread: number; at: string }
  | { type: "router_started"; at: string }
  | { type: "router_finished"; at: string }
  | { type: "router_failed"; message: string; at: string }
  /** A reminder was set, changed, cancelled or fired; names none, so refetch the lists shown. */
  | { type: "schedules_changed"; at: string }
  /** The tasks an agent owns or steered changed; `sessions` on GET /agents is out of date. */
  | { type: "sessions_changed"; at: string }
  | {
      type: "agent_spawned";
      agent_id: string;
      parent_agent_id: string | null;
      name: string;
      at: string;
    }
  | {
      type: "agent_modified";
      agent_id: string;
      name: string;
      active: boolean;
      at: string;
    }
  /** An agent's presence changed; Hath sends it at most once a second per agent, only when it differs from the last one sent. */
  | { type: "agent_presence"; agent_id: string; presence: AgentPresence; at: string }
  /**
   * The summarized thinking of the agent's step in flight: `thinking`, all of it so far, with a `seq` per step and `reset` when
   * a retried call starts again, and `text`, its one-line tail.
   */
  | { type: "agent_thought"; agent_id: string; step: number; text: string; thinking: string; seq: number; reset?: boolean; at: string }
  | {
      type: "device_command";
      command_id: string;
      node_name: string;
      tool: string;
      args: Record<string, unknown>;
      at: string;
    };

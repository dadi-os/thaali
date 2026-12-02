/**
 * Agent log event kinds from Hath. `response` is one model call's output,
 * blocks in order (thinking, text, tool_use), logged before its tools run;
 * `tool_result` carries the tool's name and outcome. Speech lives in messages, not logs.
 */
export type LogEvent = "response" | "tool_result";

/**
 * A message's kind: `notice` is hath's note to an agent, `utterance` the router's, `reminder` a reminder firing (a message from
 * the agent to itself, never in Ankur's thread).
 */
export type MessageKind = "message" | "notice" | "utterance" | "reminder";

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
  /** The agent's messages to you after `read_seq`; notices are not counted. */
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
  /** notice: hath's note to an agent; it belongs inside a run, not in the human thread. */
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

/** One router run in flight, from the moment Hath accepts a POST /router until it finishes or fails. */
export type RouterRun = {
  /** Ties the run to its `router_finished` or `router_failed`; runs can overlap. */
  run_id: string;
  /** ISO time the run was accepted. */
  at: string;
};

/** Response from Hath GET /router: the runs in flight, none when the router is idle. */
export type RouterState = {
  running: RouterRun[];
};

/** A helper task's lifecycle state in Nas; `paused` while its owner drives it, `stopped` once Ankur or Hath halted it. */
export type TaskStatus = "working" | "paused" | "idle" | "asking" | "asleep" | "stopped";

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
  /** One short sentence (`Reading piazza.com`, `Waiting on a browser helper (piazza.com)`), never model-written; null when idle or before a run's first call. */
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
  /** The icon the agent chose, a key of the icon catalogue (`GET /icons`); Hath requires one. */
  icon: string;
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
  agent_id: string;
  /** True when a running loop was ended. */
  ended_run: boolean;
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
  /** The run that wrote the row; null for rows outside any run. */
  run_id: string | null;
  created_at: string;
};

/** Where a run stands: `waiting` appears only on an agent's latest run, when the agent watches a helper task or agent. */
export type RunOutcome = "running" | "waiting" | "yielded" | "failed";

/** Model usage summed over a run's model calls; `calls` is how many. */
export type RunUsage = {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_write: number;
  cache_read: number;
};

/** What a run did, counted. */
export type RunCounts = { tool_calls: number; messages_sent: number; messages_received: number };

/** A message as the run routes return it. */
export type RunMessage = {
  id: string;
  seq: number;
  kind: MessageKind;
  from_agent_id: string | null;
  to_agent_id: string | null;
  content: string;
  created_at: string;
};

/** One run of an agent's loop as `GET /agents/:id/runs` lists it and `GET /agents/:id/runs/:run_id` opens it. */
export type RunRecord = {
  id: string;
  agent_id: string;
  started_at: string;
  /** Null while the run goes on. */
  ended_at: string | null;
  outcome: RunOutcome;
  /** Set when the outcome is `failed`. */
  error: string | null;
  usage: RunUsage;
  counts: RunCounts;
  /** True when the run's activity aged out; its messages remain. */
  activity_trimmed: boolean;
};

/** A tool call's result inside a run; `content` is cut to the server cap when `truncated`, and `chars` is the full length. */
export type RunToolResult = { content: string; is_error: boolean; truncated: boolean; chars: number };

/** One tool call of a turn, paired with its result; `log_id` and `result` are both null while the call is in flight. */
export type RunToolCall = {
  id: string;
  name: string;
  input: unknown;
  log_id: string | null;
  result: RunToolResult | null;
};

/** One entry of a run's timeline, ordered by `ord`: a message the agent received or sent, or one model turn. */
export type RunEntry =
  | { ord: number; at: string; type: "message"; direction: "sent" | "received"; message: RunMessage }
  | {
      ord: number;
      at: string;
      type: "turn";
      usage: { input_tokens: number; output_tokens: number; cache_write: number; cache_read: number };
      thinking: string | null;
      text: string | null;
      calls: RunToolCall[];
    };

/** The step of a running run whose model call is out: all of its thinking so far. */
export type RunInFlight = { step: number; thinking: string; started_at: string };

/** The keyset position after the last run of a page; the next page starts before it. */
export type RunCursor = { started_at: string; id: string };

/** Response of GET /agents/:id/runs: one page, newest first; `next_before` is null at the end. */
export type RunList = { runs: RunRecord[]; next_before: RunCursor | null };

/** Response of GET /agents/:id/runs/:run_id. */
export type RunDetail = { run: RunRecord; entries: RunEntry[]; in_flight: RunInFlight | null };

/** GET /health — process liveness. `started_at` is process identity, not a chat epoch. */
export type HathHealth = {
  status: string;
  /** ISO time this Hath process started. */
  started_at: string;
};

/** Hath SSE event envelope. */
export type HathEvent =
  | {
      type: "message";
      agent_id: string;
      from_agent_id: string | null;
      to_agent_id: string | null;
      content: string;
      seq: number;
      /** `notice` for hath's word, `reminder` for a reminder firing (the agent to itself); absent on a message someone wrote. */
      kind?: MessageKind;
      at: string;
    }
  | { type: "run_started"; agent_id: string; run_id: string; at: string }
  | { type: "run_ended"; agent_id: string; run_id: string; outcome: Exclude<RunOutcome, "running">; at: string }
  | { type: "run_activity"; agent_id: string; run_id: string; counts: RunCounts }
  | { type: "thread_read"; agent_id: string; read_seq: number; unread: number; at: string }
  | { type: "router_started"; run_id: string; at: string }
  | { type: "router_finished"; run_id: string; at: string }
  | { type: "router_failed"; run_id: string; message: string; at: string }
  /** A reminder was set, changed, cancelled or fired; names none, so refetch the lists shown. */
  | { type: "schedules_changed"; at: string }
  /** The tasks an agent owns or steered changed; `sessions` on GET /agents is out of date. */
  | { type: "sessions_changed"; at: string }
  | {
      type: "agent_spawned";
      agent_id: string;
      parent_agent_id: string | null;
      name: string;
      icon: string;
      at: string;
    }
  | {
      type: "agent_modified";
      agent_id: string;
      name: string;
      active: boolean;
      icon: string;
      at: string;
    }
  /** An agent's presence changed; Hath sends it at most once a second per agent, only when it differs from the last one sent. */
  | { type: "agent_presence"; agent_id: string; presence: AgentPresence; at: string }
  /**
   * The summarized thinking of the agent's step in flight: `thinking`, all of it so far, with a `seq` per step and `reset` when
   * a retried call starts again, and `text`, its one-line tail.
   */
  | { type: "agent_thought"; agent_id: string; run_id: string; step: number; text: string; thinking: string; seq: number; reset?: boolean; at: string }
  | {
      type: "device_command";
      command_id: string;
      node_name: string;
      tool: string;
      args: Record<string, unknown>;
      at: string;
    };

/** GET /icons: the catalogue's version and its keys, in catalogue order. */
export type AgentIconCatalogue = {
  version: number;
  icons: string[];
};

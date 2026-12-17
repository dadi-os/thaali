import type { DurableMessage, LogRecord, ThreadItem, ThreadMessage, ThreadPage, WorkBlock, WorkEntry, WorkToolCall } from "../../types/hath";
import type { Scenario } from "../scenario";
import { agents, messages } from "./hath";
import { ago, MIN } from "./time";

/** The whole of the one tool result the fixtures cut short; a block shows its first characters. */
const LONG_RESULT = Array.from({ length: 120 }, (_, n) => `row ${n + 1}: 2026-10-${String((n % 28) + 1).padStart(2, "0")},Merchant ${n + 1},${(12.4 + n).toFixed(2)}`).join("\n");

/** How much of {@link LONG_RESULT} a block carries before it says it is cut. */
const CUT_AT = 240;

/** The calls in the newest block: name, input, what it answered and whether that was an error. */
const WORK_CALLS: ReadonlyArray<{ name: string; input: Record<string, unknown>; result: string; error?: true; text?: string; thinking?: string }> = [
  { name: "list_files", input: { path: "~/finance" }, result: "statements/\nbudget.md\nreceipts/", thinking: "The October statement should be under ~/finance/statements.\nI will list it first." },
  { name: "read_file", input: { path: "~/finance/statements/2026-10.csv" }, result: LONG_RESULT },
  { name: "read_file", input: { path: "~/finance/budget.md" }, result: "Spotify 12.40 monthly\nGym 38.00 monthly" },
  { name: "search_files", input: { pattern: "Spotify", path: "~/finance/receipts" }, result: "index unavailable: receipts are not indexed yet", error: true },
  { name: "run_command", input: { cmd: "grep -ril spotify ~/finance/receipts" }, result: '{"exit":0,"stdout":"receipts/spotify-oct.pdf\\n"}', text: "The index is down, so I searched the receipts folder directly." },
  { name: "recall", input: { query: "gym membership monthly charge, and whether the October statement lists it twice with the pending charge from the 6th", limit: 5, filters: { kinds: ["fact", "event"], since: "2026-09-01" } }, result: "Gym: $38.00 monthly, charged on the 6th." },
];

/** What a running block's model call in flight is thinking. */
const IN_FLIGHT = "The gym charge is the only one without a receipt. I should look for the gym's invoice in the mail before telling Ankur anything.";

/** One block as the fixtures hold it: its summary, and every entry `GET /agents/:id/thread` pages through. */
type FixtureBlock = { block: WorkBlock; entries: WorkEntry[] };

/** A fixture agent's thread: its messages oldest first, and its blocks by the id of the message they follow. */
type FixtureThread = { messages: ThreadMessage[]; blocks: Map<string, FixtureBlock> };

function threadMessage(message: DurableMessage): ThreadMessage {
  return { id: message.id, seq: message.seq, kind: message.kind ?? "message", from_agent_id: message.from_agent_id, to_agent_id: message.to_agent_id, content: message.content, created_at: message.created_at };
}

/** What reached the agent that is no thread message: who sent it, to whom, its kind and words. */
type Arrival = { kind: ThreadMessage["kind"]; from: string | null; to: string | null; content: string };

/** A helper agent's long draft that lands in the receiver's block; the agent then writes its own shorter version to Ankur. */
const HELPER_DRAFT: Arrival = {
  kind: "message",
  from: "statement-helper",
  to: "finance-specialist",
  content: "Draft reply for Ankur:\n\nBoth pending charges on the October statement are expected.\n\n1. Spotify, $12.40: the monthly plan, renewing on the 3rd. It was charged on the 6th because the 3rd fell on a weekend and the bank posted it the next business day.\n2. Gym, $38.00: the monthly membership, charged on the 6th. It appears once on the statement; the second line is the pending authorization for the same charge and drops off when it posts.\n\nNothing here needs disputing. If you want, I can set a reminder before the 3rd so the renewal does not surprise you, and I can check the receipts folder for the Spotify invoice so the budget file has the exact amount.\n\nSources: statements/2026-10.csv, budget.md, receipts/spotify-oct.pdf.",
};

/** A block's entries: `calls` turns (a thought on the first, words where the call has them), an arrival that is not a thread message, the last call in flight while it runs. */
function entriesOf(key: string, fromMs: number, calls: typeof WORK_CALLS, running: boolean, arrival: Arrival | null): WorkEntry[] {
  const entries: WorkEntry[] = [];
  let ord = 0;
  const at = (offsetMin: number) => new Date(fromMs + offsetMin * MIN).toISOString();
  if (arrival !== null) {
    entries.push({ ord: ord++, at: at(0), type: "message", message: { id: `${key}-arrival`, seq: 0, kind: arrival.kind, from_agent_id: arrival.from, to_agent_id: arrival.to, content: arrival.content, created_at: at(0), ...(arrival.kind === "reminder" ? { reminder_title: longWake() ? `${arrival.content.split(":")[0]}, then check every account, statement and pending charge before the end of the week and tell me-immediately-without-any-delay-or-further-questions-at-all` : arrival.content.split(":")[0] } : {}) } });
  }
  calls.forEach((call, i) => {
    const inFlight = running && i === calls.length - 1;
    const cut = call.result === LONG_RESULT;
    const toolCall: WorkToolCall = {
      id: `toolu_${key}_${i}`,
      name: call.name,
      input: call.input,
      log_id: inFlight ? null : `${key}-log-${i}`,
      result: inFlight ? null : { content: cut ? call.result.slice(0, CUT_AT) : call.result, is_error: call.error === true, truncated: cut, chars: call.result.length },
    };
    entries.push({ ord: ord++, at: at(0.2 + i * 0.3), type: "turn", usage: { input_tokens: 4, output_tokens: 320, cache_write: 1200, cache_read: 22_000 }, thinking: call.thinking ?? null, text: call.text ?? null, calls: [toolCall] });
  });
  return entries;
}

/**
 * A fixture agent's thread: a block of work after each of Ankur's messages; the one after the newest message runs while the agent
 * works; the work after the agent's second message (a reminder woke it) failed; work before the first message is `work-start`.
 */
/** `?longBlock=<n>`: the block that carries the helper's draft runs n turns, a stretch of work long enough to span thread pages. */
function longBlockTurns(): number {
  return Number(new URLSearchParams(globalThis.location?.search ?? "").get("longBlock") ?? 0);
}

/** `?longWake=1`: a reminder that woke a block has a title far wider than the block's pill. */
function longWake(): boolean {
  return new URLSearchParams(globalThis.location?.search ?? "").get("longWake") === "1";
}

/** `?wake=1`: also give blocks after the agent's own messages an agent's message or one of Hath's reports as the wake. */
function wakeCases(): boolean {
  return new URLSearchParams(globalThis.location?.search ?? "").get("wake") === "1";
}

function threadOf(scenario: Scenario, agentId: string, stopped = false): FixtureThread {
  const list = messages(scenario, agentId)
    .filter((message) => message.kind === undefined || message.kind === "message")
    .map(threadMessage);
  const working = !stopped && agents(scenario).find((agent) => agent.id === agentId)?.presence.state === "working";
  const blocks = new Map<string, FixtureBlock>();
  const reminder = (content: string): Arrival => ({ kind: "reminder", from: agentId, to: agentId, content });
  const add = (id: string, fromMs: number, toMs: number | null, calls: typeof WORK_CALLS, failed: boolean, arrival: Arrival | null) => {
    const entries = entriesOf(id, fromMs, calls, toMs === null, arrival);
    if (failed) {
      entries.push({ ord: entries.length, at: new Date(fromMs + 2 * MIN).toISOString(), type: "failure" });
    }
    const turns = entries.filter((entry): entry is Extract<WorkEntry, { type: "turn" }> => entry.type === "turn");
    const block: WorkBlock = {
      type: "work",
      id,
      from_at: new Date(fromMs).toISOString(),
      to_at: toMs === null ? null : new Date(toMs).toISOString(),
      active_ms: Math.round(((toMs ?? Date.now()) - fromMs) * 0.8),
      tool_calls: turns.reduce((sum, turn) => sum + turn.calls.length, 0),
      usage: { calls: turns.length, input_tokens: 52, output_tokens: 320 * turns.length, cache_write: 18_000, cache_read: 40_000 * turns.length },
      running: toMs === null,
      failed,
      entries: [],
      in_flight: toMs === null ? { step: turns.length + 1, thinking: IN_FLIGHT, started_at: ago(0.3 * MIN) } : null,
    };
    blocks.set(id, { block, entries });
  };
  if (list.length === 0) {
    // An agent that has never written to Ankur still works for itself: its first block ("work-start") and, while it works, a running one.
    if (scenario === "chat-rich" && agentId === "efficiency-specialist") {
      add("work-start", Date.now() - 50 * MIN, Date.now() - 40 * MIN, longBlockTurns() > 0 ? Array.from({ length: longBlockTurns() }, (_, i) => WORK_CALLS[i % WORK_CALLS.length]!) : WORK_CALLS.slice(0, 2), false, reminder("Nightly review: check what was marked Completed."));
      if (working) {
        add("work-running", Date.now() - 3 * MIN, null, WORK_CALLS, false, null);
      }
    }
    return { messages: list, blocks };
  }
  const first = Date.parse(list[0]!.created_at);
  add("work-start", first - 90 * MIN, first - 80 * MIN, WORK_CALLS.slice(0, 2), false, reminder("Morning money check: balances and anything pending."));
  list.forEach((message, index) => {
    const next = list[index + 1];
    const from = Date.parse(message.created_at) + 0.2 * MIN;
    const newest = next === undefined;
    if (newest && working) {
      add(`work-${message.seq}`, Date.now() - 3 * MIN, null, WORK_CALLS, false, longWake() ? reminder("Statement retry: check again") : null);
      return;
    }
    const to = newest ? Math.min(Date.now() - 0.5 * MIN, from + 3 * MIN) : Math.min(Date.parse(next.created_at) - 0.2 * MIN, from + 12 * MIN);
    if (to <= from) {
      return;
    }
    if (message.from_agent_id === null) {
      add(`work-${message.seq}`, from, to, newest ? WORK_CALLS : longBlockTurns() > 0 ? Array.from({ length: longBlockTurns() }, (_, i) => WORK_CALLS[i % WORK_CALLS.length]!) : WORK_CALLS.slice(0, 3), false, newest ? null : HELPER_DRAFT);
    } else if (index === 1) {
      add(`work-${message.seq}`, from, to, WORK_CALLS.slice(0, 2), true, reminder("Statement retry: try the October statement again."));
    } else if (wakeCases()) {
      // `?wake=1`: blocks woken by another agent and by one of Hath's reports, under the agent's own messages (the cases the cause line above a pill covers).
      add(`work-${message.seq}`, from, to, WORK_CALLS.slice(0, 2), false, index % 3 === 0 ? { kind: "message", from: "education-specialist", to: agentId, content: "The quiz moved to Thursday." } : index % 3 === 2 ? { kind: "failure", from: null, to: agentId, content: "Hath restarted while you were working, so you stopped before finishing. Your last step started browser_click." } : { kind: "helper_result", from: null, to: agentId, content: "Helper finished (task/browser/1):\nThe form is filled in." });
    }
  });
  return { messages: list, blocks };
}

/** One unit of a thread: a message, or one entry of a block. */
type Unit = { kind: "message"; message: ThreadMessage } | { kind: "entry"; block: string; entry: WorkEntry };

/**
 * Hath `GET /agents/:id/thread` (docs/thread-api.md): the newest `limit` units (a message or an entry each) before the cursor, oldest
 * first; a work item for every block the page holds an entry of, with only those entries and the summary of the whole block, so a
 * long block spans pages under one id; a running block with no entry yet rides the newest page.
 */
export function threadPage(scenario: Scenario, agentId: string, limit: number, before: string | null, stopped = false): ThreadPage {
  const { messages: list, blocks } = threadOf(scenario, agentId, stopped);
  const units: Unit[] = [];
  const addBlock = (id: string) => {
    for (const entry of blocks.get(id)?.entries ?? []) {
      units.push({ kind: "entry", block: id, entry });
    }
  };
  addBlock("work-start");
  addBlock("work-running");
  for (const message of list) {
    units.push({ kind: "message", message });
    addBlock(`work-${message.seq}`);
  }
  const end = before === null ? units.length : Number(before.replace(/^c/, ""));
  if (!Number.isInteger(end) || end < 0 || end > units.length) {
    throw new Error("fixtures: invalid_cursor");
  }
  const start = Math.max(0, end - limit);
  const items: ThreadItem[] = [];
  for (const unit of units.slice(start, end)) {
    if (unit.kind === "message") {
      items.push({ type: "message", message: unit.message });
      continue;
    }
    const last = items[items.length - 1];
    if (last?.type === "work" && last.id === unit.block) {
      last.entries.push(unit.entry);
    } else {
      items.push({ ...blocks.get(unit.block)!.block, entries: [unit.entry] });
    }
  }
  return { items, next_before: start === 0 ? null : `c${start}` };
}

/** Hath `GET /agents/:id/logs/:log_id`: the raw `tool_result` row of a call; throws like Hath's `log_not_found`. */
export function logRow(scenario: Scenario, agentId: string, logId: string): { log: LogRecord } {
  for (const { entries } of threadOf(scenario, agentId).blocks.values()) {
    for (const entry of entries) {
      if (entry.type !== "turn") {
        continue;
      }
      for (const call of entry.calls) {
        if (call.log_id === logId && call.result !== null) {
          const content = call.result.truncated ? LONG_RESULT : call.result.content;
          return { log: { id: logId, agent_id: agentId, event: "tool_result", payload: { name: call.name, content, is_error: call.result.is_error, tool_use_id: call.id }, created_at: entry.at } };
        }
      }
    }
  }
  throw new Error(`fixtures: log_not_found ${logId}`);
}

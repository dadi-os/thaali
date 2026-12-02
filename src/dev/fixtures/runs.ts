import type { LogRecord, RunCursor, RunDetail, RunEntry, RunList, RunMessage, RunRecord, RunToolCall } from "../../types/hath";
import type { Scenario } from "../scenario";
import { agents } from "./hath";
import { ago, MIN } from "./time";

/** One run as the fixtures hold it: its summary and the entries `GET /agents/:id/runs/:run_id` returns. */
type FixtureRun = { summary: RunRecord; entries: RunEntry[] };

/** How many runs each fixture agent has, enough for the timeline to scroll and page twice. */
const RUN_COUNT = 26;

/** Runs from this position on (newest is 0) have aged out of the activity log and keep only their messages. */
const TRIMMED_FROM = 18;

/** The whole of the one tool result the fixtures cut short; the run shows its first characters. */
const LONG_RESULT = Array.from({ length: 120 }, (_, n) => `row ${n + 1}: 2026-10-${String((n % 28) + 1).padStart(2, "0")},Merchant ${n + 1},${(12.4 + n).toFixed(2)}`).join("\n");

/** How much of {@link LONG_RESULT} a run carries before it says it is cut. */
const CUT_AT = 240;

/** The calls in the newest run: name, input, what it answered and whether that was an error. */
const WORK_CALLS: ReadonlyArray<{ name: string; input: Record<string, unknown>; result: string; error?: true; text?: string; thinking?: string }> = [
  { name: "list_files", input: { path: "~/finance" }, result: "statements/\nbudget.md\nreceipts/", thinking: "The October statement should be under ~/finance/statements.\nI will list it first." },
  { name: "read_file", input: { path: "~/finance/statements/2026-10.csv" }, result: LONG_RESULT },
  { name: "read_file", input: { path: "~/finance/budget.md" }, result: "Spotify 12.40 monthly\nGym 38.00 monthly" },
  { name: "search_files", input: { pattern: "Spotify", path: "~/finance/receipts" }, result: "index unavailable: receipts are not indexed yet", error: true },
  { name: "run_command", input: { cmd: "grep -ril spotify ~/finance/receipts" }, result: '{"exit":0,"stdout":"receipts/spotify-oct.pdf\\n"}', text: "The index is down, so I searched the receipts folder directly." },
  { name: "recall", input: { query: "gym membership monthly charge, and whether the October statement lists it twice with the pending charge from the 6th", limit: 5, filters: { kinds: ["fact", "event"], since: "2026-09-01" } }, result: "Gym: $38.00 monthly, charged on the 6th." },
];

/** The other agent that opens some of an agent's runs. */
const PEER = "efficiency-specialist";

/** A message row of a run. */
function message(seq: number, from: string | null, to: string | null, content: string, minutesAgo: number): RunMessage {
  return { id: `7c1e2b9a-3d4f-4e55-8a10-${String(seq).padStart(12, "0")}`, seq, kind: "message", from_agent_id: from, to_agent_id: to, content, created_at: ago(minutesAgo * MIN) };
}

/** The six shapes a run takes, in the order they repeat from the newest. */
const SHAPES = ["ankur", "schedule", "peer", "failed", "steer", "manual"] as const;

/** One run of an agent, number `n` counted from the newest; the newest is running when `running`, waits when `waiting`, else yielded. */
function build(agentId: string, n: number, running: boolean, waiting: boolean): FixtureRun {
  const shape = SHAPES[n % SHAPES.length]!;
  const startedMin = 4 + n * 53;
  const durationMin = running && n === 0 ? 0 : 2 + (n % 7) * 2;
  const runId = `0b6f7d5e-6a0c-4b1e-9a43-2f1d7c3a${String(1000 + n).padStart(4, "0")}`;
  const trimmed = n >= TRIMMED_FROM;
  const seq0 = 24000 - n * 4;
  const opener =
    shape === "peer" ? message(seq0, PEER, agentId, "Can you confirm the gym charge for the weekly review?", startedMin)
    : shape === "schedule" ? { ...message(seq0, agentId, agentId, "Morning money check: balances and anything pending.", startedMin), kind: "reminder" as const }
    : shape === "steer" ? { ...message(seq0, null, agentId, "A browser helper reported back: the statement page loaded.", startedMin), kind: "notice" as const }
    : shape === "manual" ? null
    : message(seq0, null, agentId, "Reconcile the October statement against the budget.", startedMin);
  const asks = n === 0 && agentId === "health-specialist";
  const reply = message(
    seq0 + 1,
    agentId,
    opener?.from_agent_id ?? null,
    asks ? "Your Thursday lecture moved to 4:00 PM, which collides with the gym block. Should I move gym to Friday morning, or keep Thursday and skip the evening study block?" : "Both pending charges are expected:\n- **$12.40** Spotify, renews on the 3rd\n- **$38.00** gym, monthly",
    startedMin - durationMin,
  );
  const entries: RunEntry[] = [];
  let ord = 0;
  const at = (offsetMin: number) => ago((startedMin - offsetMin) * MIN);
  if (opener !== null) {
    entries.push({ ord: ord++, at: opener.created_at, type: "message", direction: "received", message: opener });
  }
  if (shape === "failed" && !(running && n === 0)) {
    entries.push({ ord: ord++, at: at(durationMin), type: "message", direction: "received", message: { ...message(seq0 + 2, agentId, agentId, "[runtime] The run failed: the prompt reached the 96000-token ceiling.", startedMin - durationMin), kind: "notice" } });
  }
  if (!trimmed) {
    const usage = { input_tokens: 4, output_tokens: 310 + n * 20, cache_write: 1200, cache_read: 22_000 };
    const calls = shape === "ankur" || n === 0 ? WORK_CALLS : WORK_CALLS.slice(0, 2);
    calls.forEach((call, i) => {
      const last = running && n === 0 && i === calls.length - 1;
      const cut = call.result === LONG_RESULT;
      const toolCall: RunToolCall = {
        id: `toolu_${n}_${i}`,
        name: call.name,
        input: call.input,
        log_id: last ? null : `a1f0c0de-0000-4000-8000-${String(n).padStart(4, "0")}${String(i + 1).padStart(8, "0")}`,
        result: last ? null : { content: cut ? call.result.slice(0, CUT_AT) : call.result, is_error: call.error === true, truncated: cut, chars: call.result.length },
      };
      entries.push({ ord: ord++, at: at(0.5 + i * 0.4), type: "turn", usage, thinking: call.thinking ?? null, text: call.text ?? null, calls: [toolCall] });
    });
    if (!(running && n === 0)) {
      entries.push({ ord: ord++, at: at(durationMin - 0.2), type: "message", direction: "sent", message: reply });
      entries.push({ ord: ord++, at: at(durationMin - 0.1), type: "turn", usage, thinking: null, text: null, calls: [{ id: `toolu_${n}_yield`, name: "yield", input: {}, log_id: `a1f0c0de-0000-4000-8000-${String(n).padStart(4, "0")}99999999`, result: { content: "", is_error: false, truncated: false, chars: 0 } }] });
    }
  } else if (opener !== null) {
    entries.push({ ord: ord++, at: reply.created_at, type: "message", direction: "sent", message: reply });
  }
  const toolCalls = entries.reduce((sum, entry) => sum + (entry.type === "turn" ? entry.calls.filter((call) => call.result !== null).length : 0), 0);
  const failed = shape === "failed" && !(running && n === 0);
  const summary: RunRecord = {
    id: runId,
    agent_id: agentId,
    started_at: ago(startedMin * MIN),
    ended_at: running && n === 0 ? null : ago((startedMin - durationMin) * MIN),
    outcome: running && n === 0 ? "running" : failed ? "failed" : n === 0 && waiting ? "waiting" : "yielded",
    error: failed ? "The run stopped: the prompt reached the 96000-token ceiling" : null,
    usage: trimmed ? { calls: 0, input_tokens: 0, output_tokens: 0, cache_write: 0, cache_read: 0 } : { calls: entries.filter((entry) => entry.type === "turn").length, input_tokens: 52, output_tokens: 6200 + n * 300, cache_write: 18_000, cache_read: 240_000 + n * 9000 },
    counts: {
      tool_calls: toolCalls,
      messages_sent: entries.filter((entry) => entry.type === "message" && entry.direction === "sent").length,
      messages_received: entries.filter((entry) => entry.type === "message" && entry.direction === "received").length,
    },
    activity_trimmed: trimmed,
  };
  return { summary, entries };
}

/** Every run of a fixture agent, newest first; the newest is running while the agent's loop runs. */
function runsOf(scenario: Scenario, agentId: string): FixtureRun[] {
  const agent = agents(scenario).find((candidate) => candidate.id === agentId);
  const running = agent?.presence.state === "working";
  const waiting = agent?.presence.state === "waiting";
  return Array.from({ length: RUN_COUNT }, (_, n) => build(agentId, n, running, waiting));
}

/** Hath `GET /agents/:id/runs`: a page of runs, newest first, from after `before` when given. */
export function runList(scenario: Scenario, agentId: string, limit: number, before: RunCursor | null): RunList {
  const all = runsOf(scenario, agentId);
  const start = before === null ? 0 : all.findIndex((run) => run.summary.id === before.id) + 1;
  const page = all.slice(start, start + limit);
  const last = page[page.length - 1];
  return { runs: page.map((run) => run.summary), next_before: start + limit < all.length && last !== undefined ? { started_at: last.summary.started_at, id: last.summary.id } : null };
}

/** Hath `GET /agents/:id/runs/:run_id`; throws like Hath's `run_not_found` when the agent has no such run. A running run carries its step in flight. */
export function runDetail(scenario: Scenario, agentId: string, runId: string): RunDetail {
  const found = runsOf(scenario, agentId).find((run) => run.summary.id === runId);
  if (found === undefined) {
    throw new Error(`fixtures: run_not_found ${runId}`);
  }
  const turns = found.entries.filter((entry) => entry.type === "turn").length;
  const inFlight = found.summary.outcome === "running" ? { step: turns + 1, thinking: "The gym charge is the only one without a receipt. I should look for the gym's invoice in the mail before telling Ankur anything.", started_at: ago(0.3 * MIN) } : null;
  return { run: found.summary, entries: found.entries, in_flight: inFlight };
}

/** Hath `GET /agents/:id/logs/:log_id`: the raw `tool_result` row of a call; throws like Hath's `log_not_found`. */
export function logRow(scenario: Scenario, agentId: string, logId: string): { log: LogRecord } {
  for (const run of runsOf(scenario, agentId)) {
    for (const entry of run.entries) {
      if (entry.type !== "turn") {
        continue;
      }
      for (const call of entry.calls) {
        if (call.log_id === logId && call.result !== null) {
          const content = call.result.truncated ? LONG_RESULT : call.result.content;
          return { log: { id: logId, agent_id: agentId, event: "tool_result", payload: { name: call.name, content, is_error: call.result.is_error, tool_use_id: call.id }, run_id: run.summary.id, created_at: entry.at } };
        }
      }
    }
  }
  throw new Error(`fixtures: log_not_found ${logId}`);
}

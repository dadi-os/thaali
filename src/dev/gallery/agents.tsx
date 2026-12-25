import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AgentTool } from "../../features/agents/sessions";
import { ThreadFloat } from "../../features/chat/ThreadFloat";
import { ToolList } from "../../features/chat/work/ToolList";
import { ToolStack } from "../../features/chat/work/ToolStack";
import { WorkPill } from "../../features/chat/work/WorkPill";
import { AGENTS_QUERY_KEY } from "../../shared/hooks/useEvents";
import type { AgentPresence, WorkBlock, WorkEntry } from "../../types/hath";
import { agents } from "../fixtures/hath";
import { ago, MIN } from "../fixtures/time";
import { ConversationRow } from "../../shared/components/Thread/ConversationRow";
import { ThreadHeader } from "../../shared/components/Thread/ThreadHeader";
import { CASES } from "./cases";
import { Connected } from "./files";

const ROW_NAMES = ["career-manager", "networking-specialist", "resume-specialist", "finance-specialist", "health-specialist", "coding-manager", "browser-manager", "schedule-specialist"];

/** Eight rail rows on the rail's ground, one selected: the agent's name is its only identity. */
CASES["agent.rows"] = () => (
  <div className="rail" style={{ width: 340, padding: 8, borderRadius: 20, background: "var(--rail-ground)" }}>
    {ROW_NAMES.map((name, i) => (
      <ConversationRow
        key={name}
        conversation={{ agent_id: name, agent_name: name, last_message: "Done: the weekly summary is in your inbox.", last_at: new Date(Date.now() - i * 3_600_000).toISOString(), from_user: i % 3 === 0 }}
        selected={i === 3}
        wide={false}
        now={Date.now()}
        onOpen={() => undefined}
        onShowDetails={() => undefined}
        actions={{ unread: 0, stoppable: false, onOpenInHath: () => undefined, onStop: () => undefined }}
      />
    ))}
  </div>
);

const header = (title: string, width: number) => () => (
  <div style={{ position: "relative", width, height: 80 }}>
    <ThreadHeader onBack={() => undefined} title={title} onOpenDetails={() => undefined} />
  </div>
);
CASES["thread.header.working"] = header("finance-specialist", 360);
CASES["thread.header.idle"] = header("health-specialist", 360);
CASES["thread.header.narrow"] = header("finance-specialist", 260);

const PILL_PRESENCE = { state: "working" as const, activity: "Reading gradescope.com", waiting_on: [], since: new Date().toISOString() };

const HOME = "/var/home/ankur";
/** A tool as the stack cases draw it: last steered `min` minutes ago. */
const tool = (kind: "browser" | "terminal", id: string, name: string, detail: string, active: boolean, min: number, status: AgentTool["status"] = active ? "working" : "idle"): AgentTool => ({
  key: kind === "browser" ? `tab:${id}` : `task/terminal/${id}`,
  kind,
  name,
  detail,
  active,
  status,
  at: ago(min * MIN),
  target: kind === "browser" ? { kind: "tab", id } : { kind: "task", address: `task/terminal/${id}` },
});
/** Nine tabs and terminals, most recently steered first, working and idle mixed, with a long title and a long command among them. */
const TOOLS: AgentTool[] = [
  tool("browser", "t9", "Statements", "chase.example.com", true, 0),
  tool("terminal", "c5728f", "Build the fixture transport for thaali and run the type-check, then report what failed.", "~/projects/thaali · npm run build", true, 1),
  tool("browser", "t13", "Account activity", "chase.example.com", false, 23),
  tool("terminal", "b7710c", "Read-only check of the failing nas CI run, then summarise which job failed and why.", "~/projects/nas · gh run view 481 --log-failed", false, 31),
  tool("browser", "t20", "Sapphire Preferred: October statement, pending charges and merchants, page 2 of 3 | Chase Online Banking", "secure.chase.example.com", false, 38, "idle"),
  tool("terminal", "a1", "Reconcile the receipts folder against the October statement", "~/finance · asking which Spotify charge is the duplicate", true, 40, "asking"),
  tool("browser", "t21", "Gym membership portal", "members.gym.example", false, 44),
  tool("terminal", "a2", "Convert the scanned receipts to text", "~/finance/receipts", true, 47, "working"),
  tool("browser", "t22", "Spotify receipts", "spotify.example.com", false, 52),
];
const COUNTS = [0, 1, 2, 3, 5, 9];

/** The live pill as the app draws it, with `count` tools; `spread` holds the stack spread as a pointer on it would. */
function StackPill({ tools, spread = false, state = "working" }: { tools: AgentTool[]; spread?: boolean; state?: "working" | "waiting" }) {
  return (
    <WorkPill kind={state} label={state} grow="up" glyphs={tools.length === 0 ? undefined : <ToolStack tools={tools} spread={spread} onSpread={() => undefined} onOpen={() => undefined} />} summary={<ToolList tools={tools} onOpen={() => undefined} />} />
  );
}

/** Every size of the stack in one sheet: none, one, two, three, five and nine tools (nine is four and "+5"), shut on the left and spread on the right, working and waiting. */
CASES["thread.pill.stack"] = () => (
  <div className="flex flex-col gap-4 p-8" style={{ width: 620 }}>
    {COUNTS.map((count) => (
      <div key={count} className="flex items-center gap-6">
        <span className="w-6 text-right text-[12px] text-ink-ghost tabular-nums">{count}</span>
        <div className="flex w-[210px] justify-center">
          <StackPill tools={TOOLS.slice(0, count)} />
        </div>
        <div className="flex flex-1 justify-center">
          <StackPill tools={TOOLS.slice(0, count)} spread state={count % 2 === 0 ? "working" : "waiting"} />
        </div>
      </div>
    ))}
    <div className="flex items-center gap-6">
      <span className="w-6 text-right text-[12px] text-ink-ghost">idle</span>
      <div className="flex w-[210px] justify-center">
        <StackPill tools={TOOLS.filter((item) => !item.active).slice(0, 3)} state="waiting" />
      </div>
      <div className="flex flex-1 justify-center">
        <StackPill tools={[TOOLS[2]!, TOOLS[0]!, TOOLS[3]!]} spread state="waiting" />
      </div>
    </div>
  </div>
);

/** The live pill in its real row with a stack whose order turns: `window.__turnStack()` brings the last tool to the front, `window.__dropTool()` closes the front one. */
function TurningPill({ count }: { count: number }) {
  const [tools, setTools] = useState(() => TOOLS.slice(0, count));
  useEffect(() => {
    const host = window as unknown as { __turnStack?: () => void; __dropTool?: () => void };
    host.__turnStack = () => setTools((held) => [{ ...held[held.length - 1]!, active: true, status: "working" }, ...held.slice(0, -1)]);
    host.__dropTool = () => setTools((held) => held.slice(1));
  }, []);
  return (
    <div style={{ width: 420, padding: "64px 0 8px" }}>
      <ThreadFloat state="working" presence={PILL_PRESENCE} agentId="finance-specialist" block={null} tools={tools} showsNewest={false} onNewest={() => undefined} />
    </div>
  );
}
for (const count of COUNTS) {
  CASES[`thread.pill.stack.${count}`] = () => <TurningPill count={count} />;
}

const turn = (ord: number, thinking: string | null, calls: Array<{ name: string; input: unknown; result?: string; error?: boolean }>): WorkEntry => ({
  ord,
  at: ago((12 - ord) * MIN),
  type: "turn",
  usage: { input_tokens: 4200, output_tokens: 310, cache_write: 0, cache_read: 18000 },
  thinking,
  text: null,
  calls: calls.map((call, index) => ({ id: `c${ord}-${index}`, name: call.name, input: call.input, log_id: `log-${ord}-${index}`, result: call.result === undefined ? null : { content: call.result, is_error: call.error ?? false, truncated: false, chars: call.result.length } })),
});
/** A block whose lines point at everything the app can open: files, a tab, a terminal, another agent, a public page; and one that points at nothing. */
const LINKED_BLOCK: WorkBlock = {
  type: "work",
  id: "work-links",
  from_at: ago(12 * MIN),
  to_at: null,
  active_ms: 9 * MIN,
  tool_calls: 8,
  usage: { calls: 6, input_tokens: 30200, output_tokens: 2400, cache_write: 9000, cache_read: 222000 },
  running: true,
  failed: false,
  in_flight: null,
  entries: [
    turn(0, "The October statement is in the box; the pending charges need the bank's own page.", [
      { name: "read_file", input: { path: `${HOME}/Documents/Finance/Statements/2026-10.csv` }, result: "date,merchant,amount\n2026-10-03,Spotify,12.40" },
      { name: "steer_browser", input: { message: "Read only. Chase checking: the two pending charges and their merchants." }, result: '{"tab":"t9"}' },
    ]),
    { ord: 1, at: ago(9 * MIN), type: "message", message: { id: "m1", seq: 41, kind: "message", from_agent_id: "career-manager", to_agent_id: "finance-specialist", content: "When you have the October total, send it over: the relocation budget depends on it.", created_at: ago(9 * MIN) } },
    turn(2, null, [
      { name: "steer_terminal", input: { message: "Reconcile the receipts folder against the October statement and list anything charged twice.", workdir: `${HOME}/Documents/Finance` }, result: '{"id":"task/terminal/c5728f"}' },
      { name: "web_fetch", input: { url: "https://www.consumerfinance.gov/ask-cfpb/what-is-a-pending-transaction/" }, result: "A pending transaction is one the bank has authorised but not yet posted." },
      { name: "steer_browser", input: { tab: "t13", message: "Open the activity for October 6 and read the gym charge." }, result: '{"tab":"t13"}' },
    ]),
    turn(3, "Both charges are real. The summary goes in the box and career-manager gets the total.", [
      { name: "write_file", input: { path: `${HOME}/Documents/Finance/october-summary.md`, content: "# October\n\nTotal 2,184.20" }, result: "written" },
      { name: "send_message", input: { to: "career-manager", content: "October total: 2,184.20. Summary: [october-summary.md](file:///var/home/ankur/Documents/Finance/october-summary.md)" }, result: "sent" },
      { name: "recall_memory", input: { query: "gym membership monthly charge" }, result: "Gym 38.00 monthly" },
    ]),
  ],
};
const WAITING_PRESENCE: AgentPresence = {
  state: "waiting",
  activity: "Waiting on career-manager",
  waiting_on: [
    { kind: "agent", agent_id: "career-manager" },
    { kind: "helper", task: "task/browser/3f2a91", helper: "browser", status: "working", host: "chase.example.com" },
    { kind: "helper", task: "task/terminal/c5728f", helper: "terminal", status: "working", host: null },
  ],
  since: ago(3 * MIN),
};

/** The live pill over a real thread column, ready to be opened: its status, its tabs and terminals, and a block whose lines are links. */
function LinkedPill({ presence, count }: { presence: AgentPresence; count: number }) {
  const client = useQueryClient();
  useState(() => client.setQueryData(AGENTS_QUERY_KEY, agents("normal")));
  return (
    <div style={{ width: "min(640px, 100vw)", padding: "880px 0 8px" }}>
      <ThreadFloat state={presence.state} presence={presence} agentId="finance-specialist" block={LINKED_BLOCK} tools={TOOLS.slice(0, count)} showsNewest={false} onNewest={() => undefined} />
    </div>
  );
}
const linked = (presence: AgentPresence, count: number) => () => (
  <Connected>
    <LinkedPill presence={presence} count={count} />
  </Connected>
);
CASES["thread.pill.open.working"] = linked({ ...PILL_PRESENCE, activity: "Reading chase.example.com", since: ago(4 * MIN) }, 5);
CASES["thread.pill.open.waiting"] = linked(WAITING_PRESENCE, 9);
CASES["thread.pill.open.one"] = linked({ ...PILL_PRESENCE, since: ago(40_000) }, 1);

import * as hath from "../fixtures/hath";
import { nasTasks } from "../fixtures/tasks";
import { AgentSheetPanel, type StopState } from "../../features/agents/sheet/Panel";
import type { SheetTask } from "../../features/agents/sheet/HelperTasks";
import type { Scenario } from "../scenario";
import { CASES } from "./cases";

/** The agent sheet's cases: the popover's content for an agent of the fixtures; its wakes are read from the fixture transport. */

const noop = () => undefined;
const resolved = () => Promise.resolve();
const idle = { pending: false, result: null, error: null };

type SheetCase = {
  scenario: Scenario;
  agentId: string;
  /** How the Stop control stands. */
  stop?: StopState;
  /** Helper tasks added to the agent's own, as `[hex, status]`: a mix the fixtures do not hold. */
  extra?: ReadonlyArray<readonly [string, SheetTask["task"]["status"]]>;
  /** Whether the agent's own tasks are left out. */
  bare?: boolean;
};

/** The sheet of one fixture agent, as tall as the popover grows. */
function sheet({ scenario, agentId, stop = idle, extra = [], bare = false }: SheetCase) {
  const agent = hath.agents(scenario).find((candidate) => candidate.id === agentId);
  if (agent === undefined) {
    throw new Error(`no fixture agent ${agentId}`);
  }
  const nas = nasTasks(scenario);
  const own = bare ? [] : agent.sessions.tasks;
  const tasks: SheetTask[] = own.map((task) => {
    const live = nas.find((candidate) => candidate.task === task.id);
    if (live === undefined) {
      throw new Error(`no Nas task ${task.id}`);
    }
    return { task: { ...task, status: live.status }, question: live.state };
  });
  for (const [hex, status] of extra) {
    tasks.push({ task: { id: `task/browser/${hex}`, kind: "browser", status, purpose: `Check ${hex} listing`, current: "example.com", last_activity: new Date(Date.now() - 40 * 60_000).toISOString() }, question: "" });
  }
  return (
    <div style={{ display: "flex", width: 440, height: 620 }}>
      <AgentSheetPanel
        agent={agent}
        tasks={tasks}
        onHaltTask={resolved}
        thought={agent.presence.state === "working" ? THOUGHT : null}
        live={agent.presence.state === "working" ? { wakeId: "live", counts: { tool_calls: 7, messages_sent: 0, messages_received: 1 } } : undefined}
        stop={stop}
        onStop={noop}
        routines={{ kind: "ready", items: hath.routines(agentId) }}
        onCancelRoutine={resolved}
        onCancelReminder={resolved}
        parent={hath.agents(scenario).find((candidate) => candidate.id === agent.parent_agent_id && candidate.active) ?? null}
        onSelectAgent={noop}
        nameOf={(id) => id ?? "Ankur"}
        connected
        onOpenThread={noop}
        now={Date.now()}
      />
    </div>
  );
}

/** The tail of thinking the working sheet shows. */
const THOUGHT = "…Spotify at $12.40 and the gym at $38.00. Both match the budget lines, so neither is a surprise.";

CASES["agent.sheet.working"] = () => sheet({ scenario: "normal", agentId: "finance-specialist" });
CASES["agent.sheet.waiting"] = () => sheet({ scenario: "asking", agentId: "networking-specialist" });
CASES["agent.sheet.overdue"] = () => sheet({ scenario: "normal", agentId: "coding-manager" });
CASES["agent.sheet.stopped"] = () => sheet({ scenario: "normal", agentId: "efficiency-specialist" });
CASES["agent.sheet.needs-input"] = () => sheet({ scenario: "normal", agentId: "health-specialist" });
CASES["agent.sheet.blocked"] = () => sheet({ scenario: "normal", agentId: "cse-300-specialist" });
CASES["agent.sheet.idle"] = () => sheet({ scenario: "normal", agentId: "career-manager" });
CASES["agent.sheet.tasks-mixed"] = () => sheet({ scenario: "normal", agentId: "career-manager", bare: true, extra: [["a1b2c3", "idle"], ["f00d42", "working"], ["d4e5f6", "asleep"]] });
CASES["agent.sheet.tasks-idle"] = () => sheet({ scenario: "normal", agentId: "career-manager", bare: true, extra: [["a1b2c3", "idle"], ["d4e5f6", "asleep"]] });
CASES["agent.sheet.tasks-none"] = () => sheet({ scenario: "normal", agentId: "career-manager", bare: true });

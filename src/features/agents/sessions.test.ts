import { describe, expect, it } from "vitest";
import { fixtureAgentWorkspace, fixtureTab, fixtureWorkspace } from "../../dev/fixtures/web";
import type { AgentSessions, AgentTask, TaskStatus } from "../../types/hath";
import type { NasWebTab, NasWebTree } from "../../types/nas";
import { agentTools, TOOL_STACK_CAP, toolStack, toolStateWords, type AgentTool } from "./sessions";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const at = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const tab = (id: string, workspace: string, title: string, usedMin: number, extra: Partial<NasWebTab> = {}) =>
  fixtureTab(id, workspace, 0, false, title, `https://${id}.example.com/page`, { created_by: "agent:finance", last_used_at: at(usedMin), ...extra });
const task = (id: string, kind: "browser" | "terminal", status: TaskStatus, minAgo: number, purpose = `purpose of ${id}`): AgentTask => ({ id: `task/${kind}/${id}`, kind, status, purpose, current: `~/dir · ${id}`, last_activity: at(minAgo) });
const tree = (tabs: NasWebTab[]): NasWebTree => ({ rev: 1, workspaces: [fixtureWorkspace("w-mine", "Home", 0), fixtureAgentWorkspace("w-fin", "finance", 0, true), fixtureAgentWorkspace("w-other", "career", 1, true)], folders: [], tabs });
const sessions = (...tasks: AgentTask[]): AgentSessions => ({ tasks });
const keys = (tools: AgentTool[]) => tools.map((tool) => tool.key);

describe("agentTools", () => {
  it("lists the agent's own tabs and its active and idle terminals, most recently steered first", () => {
    const tools = agentTools(
      "finance",
      sessions(task("a", "terminal", "idle", 4), task("b", "terminal", "working", 0.5), task("c", "terminal", "asking", 9), task("d", "terminal", "paused", 30)),
      tree([tab("t1", "w-fin", "Statements", 2, { driving: { task: "task/browser/r1", since: at(2), instruction: "read" } }), tab("t2", "w-fin", "Activity", 20)]),
    );
    expect(keys(tools)).toEqual(["task/terminal/b", "tab:t1", "task/terminal/a", "task/terminal/c", "tab:t2", "task/terminal/d"]);
    expect(tools.map((tool) => tool.active)).toEqual([true, true, false, true, false, true]);
    expect(tools[1]).toMatchObject({ kind: "browser", name: "Statements", detail: "t1.example.com", status: "working", target: { kind: "tab", id: "t1" } });
    expect(tools[0]).toMatchObject({ kind: "terminal", name: "purpose of b", detail: "~/dir · b", target: { kind: "task", address: "task/terminal/b" } });
  });

  it("leaves out what is closed: asleep, stopped and finished tasks, browser runs (the tab stands for them), and tabs no longer in the tree", () => {
    const tools = agentTools(
      "finance",
      sessions(task("a", "terminal", "asleep", 1), task("b", "terminal", "stopped", 1), task("c", "terminal", "finished", 1), task("r1", "browser", "working", 0), task("r0", "browser", "finished", 5)),
      tree([tab("t1", "w-fin", "Statements", 2)]),
    );
    expect(keys(tools)).toEqual(["tab:t1"]);
  });

  it("takes only tabs of the agent's own workspace, never Ankur's or another agent's", () => {
    const tools = agentTools("finance", undefined, tree([tab("t1", "w-mine", "Mine", 1, { created_by: "user" }), tab("t2", "w-other", "Career's", 1), tab("t3", "w-fin", "Its own", 3)]));
    expect(keys(tools)).toEqual(["tab:t3"]);
  });

  it("shows terminals alone while the browsing tree is not read, and nothing with neither", () => {
    expect(keys(agentTools("finance", sessions(task("a", "terminal", "idle", 4)), undefined))).toEqual(["task/terminal/a"]);
    expect(agentTools("finance", undefined, undefined)).toEqual([]);
  });

  it("names an untitled tab by its host and a terminal with no purpose plainly, with whitespace folded", () => {
    const tools = agentTools("finance", sessions(task("a", "terminal", "idle", 4, "  "), task("b", "terminal", "idle", 5, "Build\n  the app")), tree([tab("t1", "w-fin", " ", 1)]));
    expect(tools.map((tool) => tool.name)).toEqual(["t1.example.com", "Terminal", "Build the app"]);
  });

  it("keeps a tab before a terminal steered at the same instant, and an unreadable time last", () => {
    const tools = agentTools("finance", sessions(task("a", "terminal", "idle", 2), { ...task("b", "terminal", "idle", 0), last_activity: "never" }), tree([tab("t1", "w-fin", "Tab", 2)]));
    expect(keys(tools)).toEqual(["tab:t1", "task/terminal/a", "task/terminal/b"]);
  });
});

describe("toolStack", () => {
  const some = (count: number) => agentTools("finance", sessions(...Array.from({ length: count }, (_, i) => task(`t${i}`, "terminal", "idle", i))), undefined);

  it("draws every tool up to the cap, front first", () => {
    for (const count of [0, 1, 2, TOOL_STACK_CAP]) {
      const stack = toolStack(some(count));
      expect(stack.shown).toHaveLength(count);
      expect(stack.more).toBe(0);
    }
    expect(keys(toolStack(some(3)).shown)).toEqual(["task/terminal/t0", "task/terminal/t1", "task/terminal/t2"]);
  });

  it("draws the one left over instead of a +1, and counts the rest past that", () => {
    expect(toolStack(some(TOOL_STACK_CAP + 1))).toMatchObject({ more: 0, shown: { length: TOOL_STACK_CAP + 1 } });
    expect(toolStack(some(TOOL_STACK_CAP + 2))).toMatchObject({ more: 2, shown: { length: TOOL_STACK_CAP } });
    const nine = toolStack(some(9));
    expect(nine.more).toBe(5);
    expect(keys(nine.shown)).toEqual(["task/terminal/t0", "task/terminal/t1", "task/terminal/t2", "task/terminal/t3"]);
  });
});

describe("toolStateWords", () => {
  it("says what a tool is doing, and for an idle one how long since it was used", () => {
    const [working, idle, asking, paused] = agentTools("finance", sessions(task("a", "terminal", "working", 0), task("b", "terminal", "idle", 23), task("c", "terminal", "asking", 30), task("d", "terminal", "paused", 40)), undefined);
    expect(toolStateWords(working!, NOW)).toBe("working");
    expect(toolStateWords(idle!, NOW)).toBe("idle · 23m");
    expect(toolStateWords(asking!, NOW)).toBe("waiting on its agent");
    expect(toolStateWords(paused!, NOW)).toBe("you are driving");
  });
});

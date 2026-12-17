import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import { agentTabGroups } from "../tree";
import { selectedWorkspace } from "./state";

describe("which workspace the sidebar shows", () => {
  const tree = webTree("normal");
  it("keeps the chosen workspace of his own, else the first, and never an agent's", () => {
    expect(selectedWorkspace(tree, "w-personal")).toBe("w-personal");
    expect(selectedWorkspace(tree, "w-gone")).toBe("w-bio");
    expect(selectedWorkspace(tree, "w-appmgr")).toBe("w-bio");
    expect(selectedWorkspace({ ...tree, workspaces: tree.workspaces.filter((w) => w.owner !== undefined) }, null)).toBeNull();
  });
  it("lists the agents' live tabs grouped under their workspace, and nothing when none is browsing", () => {
    expect(agentTabGroups(tree).map((group) => [group.workspace.id, group.tabs.map((tab) => tab.id)])).toEqual([
      ["w-appmgr", ["t8"]],
      ["w-finance", ["t9", "t13"]],
    ]);
    expect(agentTabGroups(webTree("web-no-agents"))).toEqual([]);
    const idle = { ...tree, workspaces: tree.workspaces.map((w) => (w.id === "w-research" ? { ...w, live: true } : w)) };
    expect(agentTabGroups(idle).map((group) => group.workspace.id)).not.toContain("w-research");
  });
  it("shows a live agent workspace while it has tabs, and falls back to the user's choice in the same pass when it goes", () => {
    expect(selectedWorkspace(tree, "w-personal", "w-finance")).toBe("w-finance");
    const retired = { ...tree, workspaces: tree.workspaces.map((w) => (w.id === "w-finance" ? { ...w, live: false } : w)) };
    expect(selectedWorkspace(retired, "w-personal", "w-finance")).toBe("w-personal");
    expect(selectedWorkspace({ ...tree, tabs: tree.tabs.filter((t) => t.workspace_id !== "w-finance") }, "w-personal", "w-finance")).toBe("w-personal");
    expect(selectedWorkspace(tree, "w-personal", "w-research")).toBe("w-personal");
  });
});

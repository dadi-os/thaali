import { describe, expect, it } from "vitest";
import { webTree } from "../../../dev/fixtures/web";
import { liveAgentWorkspaces } from "../tree";
import { selectedAgentWorkspace, selectedWorkspace } from "./state";

describe("which workspace the sidebar shows", () => {
  const tree = webTree("normal");
  it("keeps the chosen workspace of his own, else the first, and never an agent's", () => {
    expect(selectedWorkspace(tree, "w-personal")).toBe("w-personal");
    expect(selectedWorkspace(tree, "w-gone")).toBe("w-bio");
    expect(selectedWorkspace(tree, "w-appmgr")).toBe("w-bio");
    expect(selectedWorkspace({ ...tree, workspaces: tree.workspaces.filter((w) => w.owner !== undefined) }, null)).toBeNull();
  });
  it("shows the agent picked while it is live, else the first live one, and nothing when none is", () => {
    const live = liveAgentWorkspaces(tree);
    expect(live.map((w) => w.id)).toEqual(["w-appmgr", "w-finance"]);
    expect(selectedAgentWorkspace(live, "w-finance")).toBe("w-finance");
    expect(selectedAgentWorkspace(live, "w-research")).toBe("w-appmgr");
    expect(selectedAgentWorkspace([], "w-finance")).toBeNull();
    expect(liveAgentWorkspaces(webTree("web-no-agents"))).toEqual([]);
  });
});

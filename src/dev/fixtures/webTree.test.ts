import { describe, expect, it } from "vitest";
import { webTree } from "./web";
import { FixtureWeb } from "./webTree";

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return "accepted";
};

describe("the mock answers as the Nas contract does", () => {
  const web = () => new FixtureWeb(webTree("normal"));
  it("refuses every user change to an agent's workspace and its tabs with workspace_system_owned", () => {
    const mock = web();
    for (const [route, body] of [
      ["PATCH /web/workspaces/w-appmgr", { name: "x" }],
      ["DELETE /web/workspaces/w-appmgr", undefined],
      ["POST /web/workspaces/w-appmgr/tabs", { url: "https://a.example" }],
      ["PATCH /web/tabs/t8", { pinned: true }],
      ["PATCH /web/tabs/t3", { workspace_id: "w-appmgr" }],
    ] as const) {
      expect(refusal(() => mock.respond(route, body, "normal")), route).toContain("workspace_system_owned");
    }
  });
  it("answers a body that still carries group_id with invalid_request, and knows no group routes", () => {
    const mock = web();
    expect(refusal(() => mock.respond("POST /web/workspaces", { name: "x", group_id: "g" }, "normal"))).toContain("invalid_request");
    expect(refusal(() => mock.respond("POST /web/groups", { name: "x" }, "normal"))).toContain("no route");
  });
  it("creates a workspace of his own at the end of his list", () => {
    const mock = web();
    const created = mock.respond("POST /web/workspaces", { name: "Chemistry" }, "normal") as { workspace: { order: number; owner?: unknown } };
    expect(created.workspace.order).toBe(5);
    expect(created.workspace.owner).toBeUndefined();
  });
});

describe("the default fixtures carry only what live Nas sends", () => {
  /** The keys of a workspace as live Nas sends it (`GET /web/tree`): `icon` and `color` are in the type but Nas never sends them, so only `web-looks` has them. */
  const SENT = new Set(["id", "name", "order", "created_at", "owner", "live", "permissions"]);
  it.each(["normal", "web-states", "web-many", "web-agents", "web-local", "web-viewer"] as const)("%s has workspaces with no icon or colour", (scenario) => {
    for (const workspace of webTree(scenario).workspaces) {
      expect(Object.keys(workspace).filter((key) => !SENT.has(key)), `${scenario}/${workspace.name}`).toEqual([]);
    }
  });
  it("keeps one separate scenario that has icons and colours", () => {
    expect(webTree("web-looks").workspaces.some((workspace) => workspace.icon !== undefined && workspace.color !== undefined)).toBe(true);
  });
});

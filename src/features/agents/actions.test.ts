import { describe, expect, it } from "vitest";
import { agents } from "../../dev/fixtures/hath";
import type { Action } from "../../shared/interaction/actions";
import { agentActions } from "./actions";

describe("agent actions", () => {
  it("offers its thread and copies, with no Show details (a click on the row or node shows them)", () => {
    const ids = agentActions(agents("normal")[0]!).flatMap((row) => (row === "separator" ? [] : [(row as Action).id]));
    expect(ids).toEqual(["agent.thread", "agent.copy-name", "agent.copy-id"]);
  });
});

import { expect, it } from "vitest";
import type { NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { workspacesToWarm } from "./useLocalEngine";

const workspace = (id: string, owner?: NasWebWorkspace["owner"]): NasWebWorkspace => ({ id, name: id, order: 0, ...(owner === undefined ? {} : { owner }) }) as NasWebWorkspace;

it("warms only Ankur's workspaces, never an agent's", () => {
  const tree = { workspaces: [workspace("w-mine"), workspace("w-agent", { kind: "agent", agent_id: "a1" } as unknown as NasWebWorkspace["owner"])], tabs: [], favorites: [] } as unknown as NasWebTree;
  expect(workspacesToWarm(tree)).toEqual(["w-mine"]);
  expect(workspacesToWarm(undefined)).toEqual([]);
});

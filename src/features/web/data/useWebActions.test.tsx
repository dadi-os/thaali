// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const patchTab = vi.fn();
const moveTab = vi.fn();
const toasts: unknown[] = [];
vi.mock("../../../shared/api", () => ({ nas: { web: { patchTab: (...a: unknown[]) => patchTab(...a), moveTab: (...a: unknown[]) => moveTab(...a) } } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: (t: unknown) => toasts.push(t) }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";

const tab = (id: string, pinned: boolean, order: number): NasWebTab => fixtureTab(id, "w", order, pinned, id, "https://a.example");
const tree: NasWebTree = { rev: 1, groups: [], workspaces: [fixtureWorkspace("w", "g", "W", 0)], tabs: [tab("a", false, 0), tab("b", false, 1)] };

let actions: WebActions;
const client = new QueryClient();
function Probe() {
  actions = useWebActions();
  return null;
}
const pinned = () => client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.find((t) => t.id === "b")!.pinned;

beforeEach(() => {
  patchTab.mockReset();
  moveTab.mockReset();
  toasts.length = 0;
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("useWebActions", () => {
  it("applies a pin at once and keeps it when Nas accepts", async () => {
    let finish: () => void = () => undefined;
    patchTab.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const done = actions.placeTab("b", true, 0);
    await vi.waitFor(() => expect(pinned()).toBe(true));
    finish();
    await done;
    expect(patchTab).toHaveBeenCalledWith("b", { pinned: true, after: "" });
    expect(toasts).toEqual([]);
  });

  it("rolls the tree back and toasts Nas's reason when it refuses", async () => {
    patchTab.mockRejectedValue(new Error('HTTP 409: {"error":{"type":"conflict","message":"stale"}}'));
    await actions.placeTab("b", true, 0);
    expect(pinned()).toBe(false);
    expect(toasts[0]).toMatchObject({ tone: "error", body: "stale (conflict)" });
  });

  it("does not move a tab optimistically and throws so the dialog shows why", async () => {
    moveTab.mockRejectedValue(new Error("busy"));
    await expect(actions.moveTab("a", "other")).rejects.toThrow("busy");
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

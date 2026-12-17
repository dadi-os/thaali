// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const patchTab = vi.fn();
const createTab = vi.fn();
const moveTab = vi.fn();
const toasts: unknown[] = [];
vi.mock("../../../shared/api", () => ({ nas: { web: { createTab: (...a: unknown[]) => createTab(...a), patchTab: (...a: unknown[]) => patchTab(...a), moveTab: (...a: unknown[]) => moveTab(...a) } } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: (t: unknown) => toasts.push(t) }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";

const tab = (id: string, pinned: boolean, order: number): NasWebTab => fixtureTab(id, "w", order, pinned, id, "https://a.example");
const tree: NasWebTree = { rev: 1, groups: [], workspaces: [fixtureWorkspace("w", "g", "W", 0)], tabs: [tab("a", false, 0), tab("b", false, 1)], favorites: [] };

let actions: WebActions;
const client = new QueryClient();
function Probe() {
  actions = useWebActions();
  return null;
}
const pinned = () => client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.find((t) => t.id === "b")!.pinned;

beforeEach(() => {
  patchTab.mockReset();
  createTab.mockReset();
  moveTab.mockReset();
  toasts.length = 0;
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("useWebActions", () => {
  it("applies a pin at once and keeps it when Nas accepts", async () => {
    let finish: () => void = () => undefined;
    patchTab.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const done = actions.placeTab("b", "pinned", 0);
    await vi.waitFor(() => expect(pinned()).toBe(true));
    finish();
    await done;
    expect(patchTab).toHaveBeenCalledWith("b", { pinned: true, favorite: false, after: "" });
    expect(toasts).toEqual([]);
  });

  it("rolls the tree back and toasts Nas's reason when it refuses", async () => {
    patchTab.mockRejectedValue(new Error('HTTP 409: {"error":{"type":"conflict","message":"stale"}}'));
    await actions.placeTab("b", "pinned", 0);
    expect(pinned()).toBe(false);
    expect(toasts[0]).toMatchObject({ tone: "error", body: "stale (conflict)" });
  });

  it("favorites a tab at once, after the favorite it lands behind, and rolls the row back when refused", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [{ ...tab("a", true, 0), favorite: true }, tab("b", false, 1)], favorites: ["a"] });
    patchTab.mockRejectedValue(new Error("no"));
    const row = () => client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.favorites;
    await actions.placeTab("b", "favorites", 1);
    expect(patchTab).toHaveBeenCalledWith("b", { favorite: true, favorite_after: "a" });
    expect(row()).toEqual(["a"]);
    patchTab.mockResolvedValue({});
    await actions.placeTab("b", "favorites", 0);
    expect(patchTab).toHaveBeenLastCalledWith("b", { favorite: true, favorite_after: null });
  });

  it("opens a page by switching to the tab that already shows it, and makes a tab only when none does", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [{ ...tab("a", false, 0), url: "https://news.example/story?utm_source=x#top" }, tab("b", false, 1)] });
    expect((await actions.open("w", "https://news.example/story#comments")).id).toBe("a");
    expect(createTab).not.toHaveBeenCalled();
    createTab.mockResolvedValue({ id: "new" });
    expect((await actions.open("w", "https://news.example/other")).id).toBe("new");
    expect(createTab).toHaveBeenCalledWith("w", { url: "https://news.example/other" });
    await actions.open("other-workspace", "https://news.example/story");
    expect(createTab).toHaveBeenLastCalledWith("other-workspace", { url: "https://news.example/story" });
  });

  it("does not move a tab optimistically and throws so the dialog shows why", async () => {
    moveTab.mockRejectedValue(new Error("busy"));
    await expect(actions.moveTab("a", "other")).rejects.toThrow("busy");
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

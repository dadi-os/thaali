// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetUndo, undoLast } from "../../../contexts/undo";
import { ApiError } from "../../../shared/api/errors";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const patchTab = vi.fn();
const createFolder = vi.fn();
const patchFolder = vi.fn();
const deleteFolder = vi.fn();
const patchWorkspace = vi.fn();
const toasts: unknown[] = [];
vi.mock("../../../shared/api", () => ({ nas: { web: { patchTab: (...a: unknown[]) => patchTab(...a), createFolder: (...a: unknown[]) => createFolder(...a), patchFolder: (...a: unknown[]) => patchFolder(...a), deleteFolder: (...a: unknown[]) => deleteFolder(...a), patchWorkspace: (...a: unknown[]) => patchWorkspace(...a) } } }));
vi.mock("../../../shared/desktop/browser", () => ({ browserEngine: () => ({ close: async () => undefined }), localEngineAvailable: () => false, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: (toast: unknown) => toasts.push(toast), dismissToastKey: () => undefined }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";
import { withQueued } from "./useWebTree";

const tab = (id: string, pinned: boolean, order: number): NasWebTab => fixtureTab(id, "w", order, pinned, id, "https://a.example");
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [{ id: "f-0000000a", workspace_id: "w", name: "Course", order: 0 }], tabs: [tab("a", false, 0), tab("b", false, 1), { ...tab("c", true, 0), folder_id: "f-0000000a" }] };

let actions: WebActions;
const client = new QueryClient();
function Probe() {
  actions = useWebActions();
  return null;
}
const held = () => client.getQueryData<NasWebTree>(WEB_TREE_KEY)!;

beforeEach(() => {
  patchTab.mockReset().mockResolvedValue({});
  createFolder.mockReset().mockResolvedValue({});
  patchFolder.mockReset().mockResolvedValue({});
  deleteFolder.mockReset();
  patchWorkspace.mockReset().mockResolvedValue({});
  toasts.length = 0;
  resetUndo();
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("folders", () => {
  it("pins a temporary tab put into a folder, names the folder to the box only when the tab changes folder, and undoes it to its tier and place", async () => {
    await actions.placeTab("b", "pinned", 1, "f-0000000a");
    expect(held().tabs.find((t) => t.id === "b")).toMatchObject({ folder_id: "f-0000000a", order: 1, pinned: true });
    await vi.waitFor(() => expect(patchTab).toHaveBeenCalledWith("b", { pinned: true, after: "c", folder_id: "f-0000000a" }));
    await undoLast();
    expect(held().tabs.find((t) => t.id === "b")).toMatchObject({ pinned: false, order: 1 });
    expect(held().tabs.find((t) => t.id === "b")?.folder_id).toBeUndefined();
    await vi.waitFor(() => expect(patchTab).toHaveBeenLastCalledWith("b", { pinned: false, after: "a", folder_id: "" }));
    await actions.placeTab("a", "pinned", 0);
    await vi.waitFor(() => expect(patchTab).toHaveBeenLastCalledWith("a", { pinned: true, after: "" }));
  });

  it("takes a tab out of its folder into the pinned tier, where it stays pinned, and undoes it", async () => {
    await actions.placeTab("c", "pinned", 1, null);
    expect(held().tabs.find((t) => t.id === "c")).toMatchObject({ pinned: true });
    expect(held().tabs.find((t) => t.id === "c")?.folder_id).toBeUndefined();
    await vi.waitFor(() => expect(patchTab).toHaveBeenCalledWith("c", { pinned: true, after: "f-0000000a", folder_id: "" }));
    await undoLast();
    expect(held().tabs.find((t) => t.id === "c")?.folder_id).toBe("f-0000000a");
  });

  it("shows a new folder at once under a client-made id and sends it", async () => {
    const made = await actions.createFolder("w", "New folder");
    expect(made.id).toMatch(/^f-[0-9a-f]{8}$/);
    expect(held().folders.map((f) => f.name)).toEqual(["Course", "New folder"]);
    expect(held().folders[1]).toEqual({ id: made.id, workspace_id: "w", name: "New folder", order: 1 });
    await vi.waitFor(() => expect(createFolder).toHaveBeenCalledWith("w", { id: made.id, name: "New folder" }));
  });

  it("renames a folder on screen first", async () => {
    await actions.renameFolder("f-0000000a", "Biology");
    expect(held().folders[0]!.name).toBe("Biology");
    await vi.waitFor(() => expect(patchFolder).toHaveBeenCalledWith("f-0000000a", { name: "Biology" }));
  });

  it("refuses at once, in the box's words and with nothing sent, to delete a folder the tree shows tabs in", async () => {
    await expect(actions.deleteFolder("f-0000000a")).rejects.toThrow("folder f-0000000a still holds tabs; move or close them first (folder_not_empty)");
    expect(held().folders).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(deleteFolder).not.toHaveBeenCalled();
  });

  it("deletes an empty folder at once, keeps it gone over a tree read before the box heard, and undoes it through the queue where it was", async () => {
    const empty = { ...tree, tabs: tree.tabs.filter((t) => t.id !== "c") };
    client.setQueryData(WEB_TREE_KEY, empty);
    let answer: () => void = () => undefined;
    deleteFolder.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    await actions.deleteFolder("f-0000000a");
    expect(held().folders).toEqual([]);
    expect(withQueued(empty).folders).toEqual([]);
    await undoLast();
    expect(withQueued(empty).folders).toEqual([{ id: "f-0000000a", workspace_id: "w", name: "Course", order: 0 }]);
    answer();
    await vi.waitFor(() => expect(patchFolder).toHaveBeenCalledWith("f-0000000a", { order: 0 }));
    expect(deleteFolder).toHaveBeenCalledWith("f-0000000a");
    expect(createFolder).toHaveBeenCalledWith("w", { id: "f-0000000a", name: "Course" });
  });

  it("brings a folder back when the box refuses to delete it, and says why", async () => {
    const empty = { ...tree, tabs: tree.tabs.filter((t) => t.id !== "c") };
    client.setQueryData(WEB_TREE_KEY, empty);
    deleteFolder.mockRejectedValue(new ApiError('HTTP 409: {"error":{"type":"folder_not_empty","message":"the folder holds tabs"}}', "http://nas.dadi", "r", 409));
    await actions.deleteFolder("f-0000000a");
    await vi.waitFor(() => expect(toasts[0]).toMatchObject({ title: "Couldn’t delete the folder", body: "the folder holds tabs (folder_not_empty)" }));
    expect(withQueued(empty).folders).toHaveLength(1);
  });

  it("takes back a folder just made through the queue", async () => {
    deleteFolder.mockResolvedValue(undefined);
    const made = await actions.createFolder("w", "New folder");
    await undoLast();
    expect(held().folders.map((f) => f.id)).toEqual(["f-0000000a"]);
    await vi.waitFor(() => expect(deleteFolder).toHaveBeenCalledWith(made.id));
  });
});

describe("workspaces and bookmarks", () => {
  it("renames a workspace on screen first, keeps the name over a tree read before the box heard, and undoes it through the queue", async () => {
    let answer: () => void = () => undefined;
    patchWorkspace.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    await actions.renameWorkspace("w", "Work");
    expect(held().workspaces[0]!.name).toBe("Work");
    expect(withQueued(tree).workspaces[0]!.name).toBe("Work");
    answer();
    await vi.waitFor(() => expect(patchWorkspace).toHaveBeenCalledWith("w", { name: "Work" }));
    await undoLast();
    expect(held().workspaces[0]!.name).toBe("W");
    await vi.waitFor(() => expect(patchWorkspace).toHaveBeenLastCalledWith("w", { name: "W" }));
  });

  it("makes the page a pinned tab is on its bookmark at once, apart from any pin queued for the tab", async () => {
    const live = { ...tab("p", true, 0), state: "live" as const, url: "https://a.example/deep", pinned_url: "https://a.example/home" };
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [live] });
    await actions.updatePinned(live);
    expect(held().tabs[0]!.pinned_url).toBe("https://a.example/deep");
    await vi.waitFor(() => expect(patchTab).toHaveBeenCalledWith("p", { pinned_url: "https://a.example/deep" }));
    await undoLast();
    expect(held().tabs[0]!.pinned_url).toBe("https://a.example/home");
  });
});

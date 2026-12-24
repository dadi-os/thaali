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
vi.mock("../../../shared/api", () => ({ nas: { web: { patchTab: (...a: unknown[]) => patchTab(...a), createFolder: (...a: unknown[]) => createFolder(...a), patchFolder: (...a: unknown[]) => patchFolder(...a), deleteFolder: (...a: unknown[]) => deleteFolder(...a) } } }));
vi.mock("../../../shared/desktop/browser", () => ({ browserEngine: () => ({ close: async () => undefined }), localEngineAvailable: () => false, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: () => undefined, dismissToastKey: () => undefined }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";

const tab = (id: string, pinned: boolean, order: number): NasWebTab => fixtureTab(id, "w", order, pinned, id, "https://a.example");
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [{ id: "f-0000000a", workspace_id: "w", name: "Course", order: 0 }], tabs: [tab("a", false, 0), tab("b", false, 1), { ...tab("c", false, 0), folder_id: "f-0000000a" }] };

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
  resetUndo();
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("folders", () => {
  it("puts a tab into a folder at once and names the folder to the box only when the tab changes folder", async () => {
    await actions.placeTab("b", "temporary", 1, "f-0000000a");
    expect(held().tabs.find((t) => t.id === "b")).toMatchObject({ folder_id: "f-0000000a", order: 1 });
    await vi.waitFor(() => expect(patchTab).toHaveBeenCalledWith("b", { pinned: false, after: "c", folder_id: "f-0000000a" }));
    await actions.placeTab("a", "pinned", 0);
    await vi.waitFor(() => expect(patchTab).toHaveBeenLastCalledWith("a", { pinned: true, after: "" }));
  });

  it("takes a tab out of its folder with an empty folder id, and undoes it", async () => {
    await actions.placeTab("c", "temporary", 2, null);
    expect(held().tabs.find((t) => t.id === "c")?.folder_id).toBeUndefined();
    await vi.waitFor(() => expect(patchTab).toHaveBeenCalledWith("c", { pinned: false, after: "b", folder_id: "" }));
    await undoLast();
    expect(held().tabs.find((t) => t.id === "c")?.folder_id).toBe("f-0000000a");
  });

  it("shows a new folder at once under a client-made id and sends it", async () => {
    const made = await actions.createFolder("w", "New folder");
    expect(made.id).toMatch(/^f-[0-9a-f]{8}$/);
    expect(held().folders.map((f) => f.name)).toEqual(["Course", "New folder"]);
    await vi.waitFor(() => expect(createFolder).toHaveBeenCalledWith("w", { id: made.id, name: "New folder" }));
  });

  it("renames a folder on screen first", async () => {
    await actions.renameFolder("f-0000000a", "Biology");
    expect(held().folders[0]!.name).toBe("Biology");
    await vi.waitFor(() => expect(patchFolder).toHaveBeenCalledWith("f-0000000a", { name: "Biology" }));
  });

  it("throws the box's refusal to delete a folder that holds tabs, and leaves the folder", async () => {
    deleteFolder.mockRejectedValue(new ApiError('HTTP 409: {"error":{"type":"folder_not_empty","message":"the folder holds tabs"}}', "http://nas.dadi", "r", 409));
    await expect(actions.deleteFolder("f-0000000a")).rejects.toThrow(/folder_not_empty/);
    expect(held().folders).toHaveLength(1);
  });
});

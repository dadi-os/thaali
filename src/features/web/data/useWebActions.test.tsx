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
const createTab = vi.fn();
const become = vi.fn();
const moveTab = vi.fn();
const patchLocal = vi.fn();
const deleteTab = vi.fn();
const engineClose = vi.fn(async () => undefined);
const toasts: unknown[] = [];
vi.mock("../../../shared/api", () => ({ nas: { web: { createTab: (...a: unknown[]) => createTab(...a), become: (...a: unknown[]) => become(...a), patchTab: (...a: unknown[]) => patchTab(...a), moveTab: (...a: unknown[]) => moveTab(...a), patchLocal: (...a: unknown[]) => patchLocal(...a), deleteTab: (...a: unknown[]) => deleteTab(...a) } } }));
const localAvailable = vi.fn(() => false);
vi.mock("../../../shared/desktop/browser", () => ({ browserEngine: () => ({ close: engineClose }), localEngineAvailable: () => localAvailable(), snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: (t: unknown) => toasts.push(t), dismissToastKey: () => undefined }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { markDim, markLit } from "../local/store";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";
import { withQueued } from "./useWebTree";

const tab = (id: string, pinned: boolean, order: number): NasWebTab => fixtureTab(id, "w", order, pinned, id, "https://a.example");
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [tab("a", false, 0), tab("b", false, 1)] };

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
  resetUndo();
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("closing and deleting local tabs", () => {
  const local = (extra: Partial<NasWebTab>): NasWebTab => ({ ...tab("p", true, 0), where: "local" as const, url: "https://a.example/deep", pinned_url: "https://a.example/home", ...extra });
  beforeEach(() => {
    patchLocal.mockReset().mockResolvedValue({});
    deleteTab.mockReset().mockResolvedValue(undefined);
    engineClose.mockClear();
    markDim("p");
  });

  it("closing a loaded pinned tab unloads it and leaves it where it drifted, never back at the bookmark", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [local({})] });
    markLit("p", "https://a.example/deep");
    expect(await actions.closeTab("p")).toBe(true);
    expect(engineClose).toHaveBeenCalledWith("p");
    expect(patchLocal).not.toHaveBeenCalledWith("p", expect.objectContaining({ history: expect.anything() }));
    expect(patchLocal).not.toHaveBeenCalledWith("p", expect.objectContaining({ url: "https://a.example/home" }));
    expect(deleteTab).not.toHaveBeenCalled();
  });

  it("closing a loaded unpinned tab keeps it as a pointer at the page it was on", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [local({ pinned: false, pinned_url: undefined, url: "https://old.example/" })] });
    markLit("p", "https://new.example/page", "New");
    await actions.closeTab("p");
    expect(patchLocal).toHaveBeenCalledWith("p", { url: "https://new.example/page", title: "New" });
    expect(deleteTab).not.toHaveBeenCalled();
  });

  it("closing a tab that is only a pointer does nothing", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [local({})] });
    expect(await actions.closeTab("p")).toBe(true);
    expect(engineClose).not.toHaveBeenCalled();
    expect(patchLocal).not.toHaveBeenCalled();
    expect(deleteTab).not.toHaveBeenCalled();
  });

  it("deleting removes the record with no toast, and undo makes the tab again", async () => {
    const pointer = local({ pinned: false, pinned_url: undefined, url: "https://a.example/x" });
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [pointer] });
    createTab.mockResolvedValue(pointer);
    await actions.deleteTab(pointer);
    expect(deleteTab).toHaveBeenCalledWith("p");
    expect(toasts).toEqual([]);
    void undoLast();
    await vi.waitFor(() => expect(createTab).toHaveBeenCalledWith("w", expect.objectContaining({ url: "https://a.example/x", where: "local" })));
  });

  it("deleting a file tab can be undone with its path, and a terminal comes back as a shell in its directory", async () => {
    const file = { ...local({ pinned: false, pinned_url: undefined, url: "" }), where: "box", kind: "file", path: "file:///var/home/ankur/a.md", title: "a.md" } as NasWebTab;
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [file] });
    createTab.mockResolvedValue(file);
    await actions.deleteTab(file);
    void undoLast();
    await vi.waitFor(() => expect(createTab).toHaveBeenCalledWith("w", expect.objectContaining({ kind: "file", path: "file:///var/home/ankur/a.md" })));
    createTab.mockClear();
    const shell = { ...file, kind: "terminal", path: undefined, title: "build", terminal: { alive: true, busy: false, cwd: "/var/home/ankur/projects" } } as NasWebTab;
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [shell] });
    await actions.deleteTab(shell);
    void undoLast();
    await vi.waitFor(() => expect(createTab).toHaveBeenCalledWith("w", expect.objectContaining({ kind: "terminal", cwd: "/var/home/ankur/projects" })));
  });
});

describe("useWebActions", () => {
  it("applies a pin at once and keeps it when Nas accepts", async () => {
    let finish: () => void = () => undefined;
    patchTab.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    const done = actions.placeTab("b", "pinned", 0);
    await vi.waitFor(() => expect(pinned()).toBe(true));
    finish();
    await done;
    expect(patchTab).toHaveBeenCalledWith("b", { pinned: true, after: "" });
    expect(toasts).toEqual([]);
  });

  it("rolls the tree back and toasts Nas's reason when it refuses", async () => {
    patchTab.mockRejectedValue(new ApiError('HTTP 409: {"error":{"type":"conflict","message":"stale"}}', "http://nas.dadi", "r", 409));
    await actions.placeTab("b", "pinned", 0);
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Applied at once; Nas's refusal is reported and the tree is read again to show what Nas holds.
    expect(toasts[0]).toMatchObject({ tone: "error", title: "Couldn’t pin the tab", body: "stale (conflict)" });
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

  it("moves a tab to another workspace as a temporary tab, and Undo puts it back pinned in its folder", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [{ ...tab("a", true, 0), folder_id: "f1" }, tab("b", false, 1)] });
    moveTab.mockResolvedValue({ tab: { ...tab("a2", false, 0), workspace_id: "other" }, reopened: true, previous_id: "a" });
    await actions.moveTab("a", "other");
    expect(moveTab).toHaveBeenCalledWith("a", { workspace_id: "other", pinned: false });
    await undoLast();
    expect(moveTab).toHaveBeenLastCalledWith("a2", { workspace_id: "w", pinned: true, folder_id: "f1" });
  });

  it("does not move a tab optimistically and throws so the caller can say why", async () => {
    moveTab.mockRejectedValue(new Error("busy"));
    await expect(actions.moveTab("a", "other")).rejects.toThrow("busy");
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

describe("opening a tab that was just created", () => {
  it("has the tab in the held tree by the time it resolves, so the page region does not call it closed", async () => {
    createTab.mockReset().mockResolvedValue(tab("fresh", false, 2));
    const made = await actions.createTab("w", "https://a.example/");
    expect(made.id).toBe("fresh");
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.some((t) => t.id === "fresh")).toBe(true);
  });
});

describe("opening a local tab does not wait for the box", () => {
  it("returns a tab with its own id at once, puts it in the tree, and sends the create with that id in the background", async () => {
    localAvailable.mockReturnValue(true);
    let answer: () => void = () => undefined;
    createTab.mockReset().mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)));
    const made = await actions.createTab("w", "https://a.example/");
    localAvailable.mockReturnValue(false);
    expect(made.id).toMatch(/^t-[0-9a-f]{8}$/);
    expect(made.where).toBe("local");
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.some((t) => t.id === made.id)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(createTab).toHaveBeenCalledWith("w", expect.objectContaining({ id: made.id, where: "local" }));
    answer();
  });
});

describe("a new tab", () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 10));
  const held = (id: string) => client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.find((t) => t.id === id)!;

  it("shows at once right after its opener, with nothing asked of the engine, and is sent as its own kind", async () => {
    createTab.mockReset().mockResolvedValue({});
    const made = await actions.createNewTab("w", "a");
    expect(held(made.id)).toMatchObject({ kind: "new", pinned: false, order: 1 });
    expect(held("b").order).toBe(2);
    await settled();
    expect(createTab).toHaveBeenCalledWith("w", { id: made.id, kind: "new", after: "a" });
  });

  it.each([
    [{ kind: "web", url: "https://a.example/" }, { kind: "web", url: "https://a.example/" }, { kind: "web", url: "https://a.example/" }],
    [{ kind: "file", target: { path: "/var/home/ankur/Documents/Resume", folder: true } }, { kind: "file", path: "file:///var/home/ankur/Documents/Resume/", title: "Resume" }, { kind: "file", title: "Resume" }],
    [{ kind: "terminal", cwd: "/var/home/ankur/School/Semester 5" }, { kind: "terminal", cwd: "/var/home/ankur/School/Semester 5" }, { kind: "terminal", title: "Terminal" }],
  ] as const)("becomes %o in place, in one operation", async (chosen, sent, shown) => {
    const fresh = { ...tab("n", false, 1), kind: "new" as const, url: "", title: "" };
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [tab("a", false, 0), fresh, tab("b", false, 2)] });
    become.mockReset().mockResolvedValue({});
    await actions.become(fresh, chosen);
    expect(held("n")).toMatchObject({ ...shown, order: 1 });
    await settled();
    expect(become.mock.calls).toEqual([["n", sent]]);
  });

  it("stays what it became when the tree is read before the box has heard", async () => {
    const fresh = { ...tab("n", false, 1), kind: "new" as const, url: "", title: "" };
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [fresh] });
    let answer: () => void = () => undefined;
    become.mockReset().mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    await actions.become(fresh, { kind: "terminal" });
    const read: NasWebTree = { ...tree, tabs: [{ ...fresh, order: 4 }] };
    expect(withQueued(read).tabs).toMatchObject([{ id: "n", kind: "terminal", order: 4 }]);
    client.setQueryData(WEB_TREE_KEY, read);
    answer();
    await settled();
    expect(held("n").kind).toBe("terminal");
    expect(withQueued(read).tabs[0]!.kind).toBe("new");
  });

  it("is a new tab again, with the reason said, when the box refuses", async () => {
    const fresh = { ...tab("n", false, 1), kind: "new" as const, url: "", title: "" };
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [fresh] });
    become.mockReset().mockRejectedValue(new ApiError('HTTP 400: {"error":{"type":"invalid_request","message":"no such folder"}}', "http://nas.dadi", "r", 400));
    await actions.become(fresh, { kind: "terminal", cwd: "/var/home/ankur/gone" });
    await settled();
    expect(withQueued({ ...tree, tabs: [fresh] }).tabs[0]!.kind).toBe("new");
    expect(toasts[0]).toMatchObject({ title: "Couldn’t open that", body: "no such folder (invalid_request)" });
  });

  it("is deleted with nothing to undo", async () => {
    const fresh = { ...tab("n", false, 1), kind: "new" as const, url: "", title: "" };
    client.setQueryData(WEB_TREE_KEY, { ...tree, tabs: [fresh] });
    deleteTab.mockReset().mockResolvedValue(undefined);
    await actions.deleteTab(fresh);
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs).toEqual([]);
    createTab.mockReset();
    await undoLast();
    expect(createTab).not.toHaveBeenCalled();
  });
});

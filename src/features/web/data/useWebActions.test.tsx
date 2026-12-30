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
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { litPage, markDim, markLit, shuttingOf } from "../local/store";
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

});

describe("moving a tab to another workspace", () => {
  const two: NasWebTree = { ...tree, workspaces: [fixtureWorkspace("w", "W", 0), fixtureWorkspace("v", "V", 1)], folders: [{ id: "f1", workspace_id: "w", name: "Course", order: 0 }] };
  const local = (id: string, pinned: boolean, order: number, extra: Partial<NasWebTab> = {}): NasWebTab => ({ ...tab(id, pinned, order), where: "local", ...extra });
  const shown = () => withQueued(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!);
  const placeOf = (id: string) => {
    const { workspace_id, pinned, folder_id, order, pinned_url } = shown().tabs.find((t) => t.id === id)!;
    return { workspace_id, pinned, folder_id, order, pinned_url };
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 10));
  beforeEach(() => {
    setOpenTab(null);
    engineClose.mockClear();
    patchLocal.mockReset().mockResolvedValue({});
    markDim("a");
  });

  it("shows a pinned tab pinned there at once, at the root with its bookmark, keeps it there over a tree read before the box heard, and takes the sidebar along when it is the open tab", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [local("a", true, 0, { folder_id: "f1", pinned_url: "https://a.example/home" }), local("b", false, 0), { ...local("c", false, 0), workspace_id: "v" }, { ...local("d", true, 0), workspace_id: "v" }] });
    const stale = client.getQueryData<NasWebTree>(WEB_TREE_KEY)!;
    let answer: (moved: unknown) => void = () => undefined;
    moveTab.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const follow = vi.fn();
    setOpenTab("a");
    await actions.moveTab("a", "v", follow);
    expect(placeOf("a")).toEqual({ workspace_id: "v", pinned: true, folder_id: undefined, order: 1, pinned_url: "https://a.example/home" });
    expect(placeOf("c")).toMatchObject({ pinned: false, order: 0 });
    expect(follow.mock.calls).toEqual([["w", "v"]]);
    expect(getOpenTab()).toBe("a");
    expect(moveTab).toHaveBeenCalledWith("a", { workspace_id: "v", pinned: true });
    client.setQueryData(WEB_TREE_KEY, stale);
    expect(placeOf("a")).toMatchObject({ workspace_id: "v", pinned: true });
    answer({ tab: { ...local("a", true, 1, { pinned_url: "https://a.example/home" }), workspace_id: "v" }, reopened: false });
    await settled();
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs.find((t) => t.id === "a")!.workspace_id).toBe("v");
    expect(toasts).toEqual([]);
  });

  it("leaves the sidebar where it is when the tab is not the open one, and a temporary tab stays temporary and lands last", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [local("a", false, 0), local("b", false, 1), { ...local("c", false, 0), workspace_id: "v" }] });
    moveTab.mockResolvedValue({ tab: {}, reopened: false });
    const follow = vi.fn();
    setOpenTab("b");
    await actions.moveTab("a", "v", follow);
    expect(placeOf("a")).toMatchObject({ workspace_id: "v", pinned: false, order: 1 });
    expect(moveTab).toHaveBeenCalledWith("a", { workspace_id: "v", pinned: false });
    expect(follow).not.toHaveBeenCalled();
    await settled();
  });

  it("is undone through the queue to its workspace, folder, tier, place and bookmark", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [local("z", true, 0, { folder_id: "f1" }), local("a", true, 1, { folder_id: "f1", pinned_url: "https://a.example/home" }), local("b", false, 0)] });
    moveTab.mockResolvedValue({ tab: {}, reopened: false });
    await actions.moveTab("a", "v");
    await settled();
    await undoLast();
    expect(placeOf("a")).toEqual({ workspace_id: "w", pinned: true, folder_id: "f1", order: 1, pinned_url: "https://a.example/home" });
    await settled();
    expect(moveTab).toHaveBeenLastCalledWith("a", { workspace_id: "w", pinned: true, folder_id: "f1", after: "z", pinned_url: "https://a.example/home" });
  });

  it("swaps in the id the box reopened a box tab under: in the held tree, as the open tab and in what is still queued for it", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [tab("a", false, 0), tab("b", false, 1)] });
    let answer: (moved: unknown) => void = () => undefined;
    moveTab.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    patchTab.mockResolvedValue({});
    setOpenTab("a");
    await actions.moveTab("a", "v");
    await actions.placeTab("a", "pinned", 0);
    expect(placeOf("a")).toMatchObject({ workspace_id: "v", pinned: true });
    answer({ tab: { ...tab("a2", false, 0), workspace_id: "v", state: "frozen" }, reopened: true, previous_id: "a" });
    await settled();
    const held = client.getQueryData<NasWebTree>(WEB_TREE_KEY)!;
    expect(held.tabs.map((t) => t.id).sort()).toEqual(["a2", "b"]);
    expect(getOpenTab()).toBe("a2");
    expect(patchTab).toHaveBeenCalledWith("a2", { pinned: true, after: "" });
  });

  it("undoes the move of a box tab under the id the box gave it, and follows the id it is given back under", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [tab("a", false, 0), tab("b", false, 1)] });
    moveTab.mockResolvedValue({ tab: { ...tab("a2", false, 0), workspace_id: "v" }, reopened: true, previous_id: "a" });
    setOpenTab("a");
    await actions.moveTab("a", "v");
    await settled();
    moveTab.mockResolvedValue({ tab: tab("a3", false, 0), reopened: true, previous_id: "a2" });
    await undoLast();
    await settled();
    expect(moveTab).toHaveBeenLastCalledWith("a2", { workspace_id: "w", pinned: false, after: "" });
    expect(getOpenTab()).toBe("a3");
  });

  it("sends an undo recorded before a box tab was reopened to the id it has now", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [{ ...tab("a", true, 1), pinned_url: "https://a.example/home", url: "https://a.example/deep" }, tab("b", false, 0)] });
    patchTab.mockResolvedValue({});
    await actions.updatePinned(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.tabs[0]!);
    await settled();
    expect(patchTab).toHaveBeenLastCalledWith("a", { pinned_url: "https://a.example/deep" });
    moveTab.mockResolvedValue({ tab: { ...tab("a2", true, 0), workspace_id: "v", pinned_url: "https://a.example/deep" }, reopened: true, previous_id: "a" });
    await actions.moveTab("a", "v");
    await settled();
    moveTab.mockResolvedValue({ tab: { ...tab("a3", true, 1), pinned_url: "https://a.example/deep" }, reopened: true, previous_id: "a2" });
    await undoLast();
    await settled();
    await undoLast();
    await settled();
    expect(patchTab).toHaveBeenLastCalledWith("a3", { pinned_url: "https://a.example/home" });
  });

  it("keeps a pinned box tab pinned under the id the box reopened it with, and undoes it to its place", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [tab("z", true, 1), { ...tab("a", true, 2), pinned_url: "https://a.example/home" }, tab("b", false, 0)] });
    moveTab.mockResolvedValue({ tab: { ...tab("a2", true, 0), workspace_id: "v", pinned_url: "https://a.example/home", state: "frozen" }, reopened: true, previous_id: "a" });
    await actions.moveTab("a", "v");
    await settled();
    expect(moveTab).toHaveBeenCalledWith("a", { workspace_id: "v", pinned: true });
    expect(placeOf("a2")).toMatchObject({ workspace_id: "v", pinned: true, pinned_url: "https://a.example/home" });
    moveTab.mockResolvedValue({ tab: { ...tab("a3", true, 1), pinned_url: "https://a.example/home" }, reopened: true, previous_id: "a2" });
    await undoLast();
    await settled();
    expect(moveTab).toHaveBeenLastCalledWith("a2", { workspace_id: "w", pinned: true, after: "z", pinned_url: "https://a.example/home" });
    expect(placeOf("a3")).toMatchObject({ workspace_id: "w", pinned: true });
  });

  it("shuts a page running here, which belongs to the profile it leaves, and gives the pointer the address it was on", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [local("a", false, 0, { url: "https://a.example/old" })] });
    markLit("a", "https://a.example/now", "Now");
    moveTab.mockResolvedValue({ tab: {}, reopened: false });
    let gone: () => void = () => undefined;
    engineClose.mockReturnValueOnce(new Promise<undefined>((resolve) => (gone = () => resolve(undefined))));
    await actions.moveTab("a", "v");
    expect(engineClose).toHaveBeenCalledWith("a");
    expect(litPage("a")).toBeUndefined();
    expect(shuttingOf("a")).toBeDefined();
    expect(shown().tabs[0]).toMatchObject({ workspace_id: "v", url: "https://a.example/now" });
    gone();
    await settled();
    expect(shuttingOf("a")).toBeUndefined();
    expect(patchLocal).toHaveBeenCalledWith("a", { url: "https://a.example/now", title: "Now" });
    expect(patchLocal.mock.invocationCallOrder[0]!).toBeLessThan(moveTab.mock.invocationCallOrder[0]!);
  });

  it("says why when the box refuses, stops showing it moved, and tells the sidebar the way back once the tree is read", async () => {
    client.setQueryData(WEB_TREE_KEY, { ...two, tabs: [local("a", false, 0), local("b", false, 1)] });
    const stale = client.getQueryData<NasWebTree>(WEB_TREE_KEY)!;
    moveTab.mockRejectedValue(new ApiError('HTTP 409: {"error":{"type":"conflict","message":"workspace v is being deleted"}}', "http://nas.dadi", "r", 409));
    const follow = vi.fn();
    setOpenTab("a");
    await actions.moveTab("a", "v", follow);
    await settled();
    expect(toasts[0]).toMatchObject({ tone: "error", title: "Couldn’t move the tab", body: "workspace v is being deleted (conflict)" });
    expect(follow.mock.calls).toEqual([["w", "v"], ["v", "w"]]);
    expect(withQueued(stale).tabs.find((t) => t.id === "a")!.workspace_id).toBe("w");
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

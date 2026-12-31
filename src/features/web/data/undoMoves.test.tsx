// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The box: the fixture's Nas, which answers a request only when `gate` lets it through. */
const box = vi.hoisted(() => ({ respond: (_route: string, _body?: unknown): unknown => undefined, gate: Promise.resolve() as Promise<void>, sent: [] as string[] }));
vi.mock("../../../shared/api", () => {
  const ask = async (route: string, body?: unknown) => {
    if (!route.startsWith("GET")) {
      await box.gate;
      box.sent.push(route);
    }
    return box.respond(route, body);
  };
  const patch = (id: string, body: unknown) => ask(`PATCH /web/tabs/${id}`, body);
  return { nas: { web: { tree: () => ask("GET /web/tree"), patchTab: patch, moveTab: patch, patchLocal: async () => ({}), opened: async () => ({}), patchFolder: (id: string, body: unknown) => ask(`PATCH /web/folders/${id}`, body) } } };
});
vi.mock("../../../shared/desktop/browser", () => ({ browserEngine: () => ({ close: async () => undefined }), localEngineAvailable: () => true, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));
const toasts = vi.hoisted(() => [] as unknown[]);
vi.mock("../../../contexts/toasts", () => ({ pushToast: (toast: unknown) => toasts.push(toast), dismissToastKey: () => undefined }));

import { nas } from "../../../shared/api";
import { resetUndo, undoLast } from "../../../contexts/undo";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { FixtureWeb } from "../../../dev/fixtures/webTree";
import { markDim, markLit } from "../local/store";
import { folderIdOf, sectionOf, tierOf } from "../tree";
import { WEB_TREE_KEY } from "./keys";
import { useWebActions, type WebActions } from "./useWebActions";
import { withQueued } from "./useWebTree";
import { webOutbox } from "./webOutbox";

const page = (id: string, order: number, pinned: boolean, extra: Partial<NasWebTab> = {}): NasWebTab => fixtureTab(id, "w", order, pinned, id, `https://${id}.example/`, { where: "local", state: "frozen", ...(pinned ? { pinned_url: `https://${id}.example/home` } : {}), ...extra });
const onBox = { where: "box" } as const;
const file = (id: string, order: number, pinned: boolean, extra: Partial<NasWebTab> = {}): NasWebTab => page(id, order, pinned, { ...onBox, kind: "file", url: "", path: `file:///var/home/ankur/${id}.md`, pinned_url: undefined, ...(pinned ? { pinned_path: `file:///var/home/ankur/${id}-home.md` } : {}), ...extra });
const shell = (id: string, order: number, pinned: boolean, extra: Partial<NasWebTab> = {}): NasWebTab => page(id, order, pinned, { ...onBox, kind: "terminal", url: "", state: "live", terminal: { alive: true, busy: false, cwd: "/var/home/ankur" }, pinned_url: undefined, ...(pinned ? { pinned_cwd: "/var/home/ankur/School" } : {}), ...extra });

/**
 * Two workspaces. In `w`: a folder between pinned tabs, holding one of each kind, and temporary tabs; ids ending in `-box` are pages on the box, which Nas reopens under a new id when they change workspace.
 */
const start = (): NasWebTree => ({
  rev: 1,
  workspaces: [fixtureWorkspace("w", "Desk", 0), fixtureWorkspace("v", "Side", 1), fixtureWorkspace("x", "Third", 2)],
  folders: [{ id: "f", workspace_id: "w", name: "Course", order: 2 }],
  tabs: [
    page("p1", 0, true), page("p2", 1, true), page("p-box", 3, true, onBox), file("p-file", 4, true), shell("p-shell", 5, true),
    page("f1", 0, true, { folder_id: "f" }), page("f-box", 1, true, { ...onBox, folder_id: "f" }), file("f-file", 2, true, { folder_id: "f" }), shell("f-shell", 3, true, { folder_id: "f" }), page("f2", 4, true, { folder_id: "f" }),
    page("t1", 0, false), page("t2", 1, false), page("t-box", 2, false, onBox), page("t3", 3, false), file("t-file", 4, false), shell("t-shell", 5, false),
    { ...page("v1", 0, true), workspace_id: "v" }, { ...page("v2", 0, false), workspace_id: "v" },
  ],
});

/** A tab is known by what it shows, which stays when the box gives it another id. */
const nameOf = (tab: NasWebTab) => tab.title;
/** Every tab by name with where it is, as the sidebar lists them: `workspace/folder/tier: name name`, and each pinned tab's home. */
const layout = (tree: NasWebTree) => {
  const named = (id: string) => { const tab = tree.tabs.find((one) => one.id === id); return tab === undefined ? id : nameOf(tab); };
  return {
    sections: tree.workspaces.flatMap(({ id }) => [`${id} pinned: ${sectionOf(tree, id, null, "pinned").map(named).join(" ")}`, ...tree.folders.filter((folder) => folder.workspace_id === id).map((folder) => `${id} ${folder.id}: ${sectionOf(tree, id, folder.id, "pinned").map(named).join(" ")}`), `${id} temporary: ${sectionOf(tree, id, null, "temporary").map(named).join(" ")}`]),
    homes: Object.fromEntries(tree.tabs.filter((tab) => tab.pinned).map((tab) => [nameOf(tab), tab.pinned_url ?? tab.pinned_path ?? tab.pinned_cwd]).sort()),
  };
};

let actions: WebActions;
let client: QueryClient;
let root: Root;
let web: FixtureWeb;
function Probe() {
  actions = useWebActions();
  useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree() });
  return null;
}
const shown = () => withQueued(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!);
const onTheBox = () => web.respond("GET /web/tree", undefined, "normal") as NasWebTree;
const tabNamed = (name: string) => shown().tabs.find((tab) => nameOf(tab) === name)!;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
/** Until every change has reached the box and the tree has been read after it. */
const settled = async () => {
  await tick();
  await vi.waitFor(() => expect(webOutbox.pending).toBe(0));
  await tick();
};
/** Keeps the box from hearing anything until the returned function is called. */
const hold = () => {
  let release: () => void = () => undefined;
  box.gate = new Promise((resolve) => (release = resolve));
  return release;
};

beforeEach(async () => {
  web = new FixtureWeb(start());
  box.gate = Promise.resolve();
  box.sent.length = 0;
  box.respond = (route, body) => structuredClone(web.respond(route, body, "normal"));
  toasts.length = 0;
  resetUndo();
  setOpenTab(null);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(document.createElement("div"));
  act(() => root.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
  await vi.waitFor(() => expect(client.getQueryData(WEB_TREE_KEY)).toBeDefined());
});
afterEach(async () => {
  await settled();
  act(() => root.unmount());
});

const PAGES = ["p1", "p2", "p-box", "f1", "f-box", "f2", "t1", "t2", "t-box", "t3"];
const place = (name: string) => { const tab = tabNamed(name); return { tab, folder: folderIdOf(tab), tier: tierOf(tab) }; };
const toWorkspace = (name: string) => actions.moveTab(tabNamed(name).id, "v");
const reorder = (name: string) => { const { tab, folder, tier } = place(name); const ids = sectionOf(shown(), "w", folder, tier); return actions.placeTab(tab.id, tier, ids[0] === tab.id ? ids.length - 1 : 0, folder); };
const repin = (name: string) => { const { tab, tier } = place(name); return actions.placeTab(tab.id, tier === "pinned" ? "temporary" : "pinned", 1, null); };
const refile = (name: string) => { const { tab, folder } = place(name); return actions.placeTab(tab.id, "pinned", 1, folder === null ? "f" : null); };
const EVERY = [...PAGES, "p-file", "p-shell", "f-file", "f-shell", "t-file", "t-shell"];
const MOVES: [string, (name: string) => Promise<void>, string[]][] = [
  ["a move to another workspace", toWorkspace, PAGES],
  ["a reorder", reorder, EVERY],
  ["a pin or an unpin", repin, EVERY],
  ["a move into or out of a folder", refile, EVERY],
];
const CASES = MOVES.flatMap(([what, move, names]) => names.map((name) => [what, name, move] as const));

describe("Cmd+Z puts a tab back in its workspace, folder, tier and place, with its home", () => {
  it.each(CASES)("after the box has answered: %s, %s", async (_what, name, move) => {
    const before = layout(shown());
    await move(name);
    await settled();
    expect(layout(shown())).not.toEqual(before);
    await undoLast();
    expect(layout(shown())).toEqual(before);
    await settled();
    expect(layout(shown())).toEqual(before);
    expect(layout(onTheBox())).toEqual(before);
    expect(toasts).toEqual([]);
  });

  it.each(CASES)("before the box has heard: %s, %s", async (_what, name, move) => {
    const before = layout(shown());
    const release = hold();
    await move(name);
    expect(layout(shown())).not.toEqual(before);
    await undoLast();
    expect(layout(shown())).toEqual(before);
    release();
    await settled();
    expect(layout(shown())).toEqual(before);
    expect(layout(onTheBox())).toEqual(before);
    expect(toasts).toEqual([]);
  });

  it.each(["p1", "p-box", "f1", "f-box", "t2", "t-box"])("the open tab %s, its page running, is still the open one and the sidebar goes and comes back with it", async (name) => {
    for (const early of [true, false]) {
      const before = layout(shown());
      const id = tabNamed(name).id;
      if (tabNamed(name).where === "local") markLit(id, tabNamed(name).url);
      setOpenTab(id);
      const follow = vi.fn();
      const release = early ? hold() : () => undefined;
      await actions.moveTab(id, "v", follow);
      if (!early) await settled();
      await undoLast();
      release();
      await settled();
      expect(layout(shown())).toEqual(before);
      expect(layout(onTheBox())).toEqual(before);
      expect(getOpenTab()).toBe(tabNamed(name).id);
      expect(follow.mock.calls).toEqual([["w", "v"], ["v", "w"]]);
      markDim(tabNamed(name).id);
    }
  });
});

describe("Cmd+Z again and again", () => {
  it.each([
    ["each answered before the next", "answered"],
    ["all made and taken back before the box hears the first", "early"],
    ["made before the box hears the first and taken back once it has answered", "caught up"],
  ])("takes back a chain of changes to one tab, %s", async (_when, pace) => {
    for (const name of ["f1", "f-box", "t2", "t-box"]) {
      const seen = [layout(shown())];
      const release = pace === "answered" ? () => undefined : hold();
      const step = async (change: () => Promise<void>) => {
        await change();
        if (pace === "answered") await settled();
      };
      const changes = [() => reorder(name), () => toWorkspace(name), () => actions.moveTab(tabNamed(name).id, "x"), () => actions.placeTab(tabNamed(name).id, tierOf(tabNamed(name)) === "pinned" ? "temporary" : "pinned", 0, null)];
      for (const change of changes) {
        await step(change);
        seen.push(layout(shown()));
      }
      if (pace === "caught up") {
        release();
        await settled();
      }
      for (const was of seen.slice(0, -1).reverse()) {
        await step(undoLast);
        expect(layout(shown()), name).toEqual(was);
      }
      release();
      await settled();
      expect(layout(shown()), name).toEqual(seen[0]);
      expect(layout(onTheBox()), name).toEqual(seen[0]);
    }
    expect(toasts).toEqual([]);
  });

  it("puts a tab after the neighbour it had, though the box has renamed that one since", async () => {
    const before = layout(shown());
    await actions.moveTab(tabNamed("t3").id, "v");
    await settled();
    await toWorkspace("t-box");
    await settled();
    await undoLast();
    await settled();
    await undoLast();
    await settled();
    expect(layout(onTheBox())).toEqual(before);
  });
});

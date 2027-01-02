// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class FakeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;

const held: { tree: NasWebTree } = { tree: { rev: 1, workspaces: [], folders: [], tabs: [] } };
vi.mock("../data/useWebTree", () => ({ useWebTree: () => ({ query: { data: held.tree }, state: { kind: "ready" } }) }));
vi.mock("../local/useLocalEngine", () => ({ useLocalEngine: () => undefined }));
vi.mock("../local/LocalViewer", () => ({ LocalViewer: () => <div data-testid="local-viewer" /> }));
vi.mock("../data/useFolders", () => ({ folderMirror: { wanted: () => undefined, noteFiles: () => undefined }, useFolders: () => ({ known: true, folders: [], files: [] }) }));
/** Every request made of the box's web and file surface, by name. */
const asked = vi.hoisted(() => [] as string[]);
vi.mock("../../../shared/api", async (original) => {
  const recording = (prefix: string): unknown => new Proxy({}, { get: (_, name: string) => (name === "web" ? recording("web.") : (...args: unknown[]) => (asked.push(`${prefix}${name}`), name.endsWith("Url") ? "about:blank" : Promise.resolve(args))) });
  return { ...(await original<typeof import("../../../shared/api")>()), nas: recording(""), isMeshOnline: () => false };
});
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), focusApp: () => Promise.resolve() }));
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement } = await import("react");
  const made = new Map<string, unknown>();
  const plain = new Proxy({}, {
    get: (_, tag: string) => {
      if (!made.has(tag)) {
        made.set(tag, ({ children, ...props }: Record<string, unknown>) => createElement(tag, Object.fromEntries(Object.entries(props).filter(([key]) => /^(role|aria-|data-|className)/.test(key))), children as never));
      }
      return made.get(tag);
    },
  });
  return { ...real, motion: plain, AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));

import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { getBlankPage, getOpenTab, openBlankPage, resetOpenTab, setOpenTab } from "../../../contexts/webTab";
import { runMenuAction, useMenuAction } from "../../../shared/desktop/menu";
import { rememberClosed } from "../local/store";
import { PageRegion } from "./index";

const file = fixtureTab("t-file", "w", 0, false, "notes.md", "", { kind: "file", path: "file:///var/home/ankur/notes.md" });
const pinned = fixtureTab("t-pinned", "w", 0, true, "Pinned", "https://pinned.fernway.example/", { where: "local", state: "frozen" });
const loose = fixtureTab("t-loose", "w", 1, false, "Loose", "https://loose.fernway.example/", { where: "local", state: "frozen" });

/** What would answer Hide Tab if the blank page let it through. */
const behind = vi.fn();
function Behind() {
  useMenuAction("tab.hide", behind);
  return null;
}

let root: Root;
let host: HTMLElement;
/** Menu items dedupe a chord that arrives twice at once: each run is a second after the last. */
let clock = 0;
const run = async (id: string) => {
  let answered = false;
  clock += 1000;
  await act(async () => void (answered = runMenuAction(id, undefined, clock)));
  return answered;
};

let client: QueryClient;
/** Draws the region, again after the tree the box holds has changed. */
const draw = () =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Behind />
          <PageRegion />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );

beforeEach(async () => {
  asked.length = 0;
  behind.mockClear();
  held.tree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [pinned, file, loose] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient();
  await draw();
});
afterEach(async () => {
  await act(async () => resetOpenTab());
  act(() => root.unmount());
  host.remove();
});

const blank = () => act(async () => openBlankPage("t-blank", "w"));

describe("the blank page in the page region", () => {
  it("shows the stage and its bar with no tab, and asks the box nothing", async () => {
    await blank();
    const stage = host.querySelector<HTMLElement>(".cmd-stage")!;
    expect(stage.dataset.kind).toBe("blank");
    expect(stage.hasAttribute("data-blank-page")).toBe(true);
    expect(host.querySelector('[role="region"]')?.getAttribute("aria-label")).toBe("Blank tab");
    expect(host.querySelector(".cmd-bar")?.getAttribute("data-place")).toBe("hero");
    expect(host.querySelector(".cmd-teach")?.hasAttribute("data-shown")).toBe(true);
    expect(getOpenTab()).toBeNull();
    expect(asked).toEqual([]);
  });

  it("goes back on Hide Tab to the tab that was on show before it, and closes nothing", async () => {
    await act(async () => setOpenTab("t-file"));
    expect(await run("tab.new")).toBe(true);
    asked.length = 0;
    expect(await run("tab.hide")).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBe("t-file");
    expect(held.tree.tabs.map((tab) => tab.id)).toEqual(["t-pinned", "t-file", "t-loose"]);
    expect(asked.filter((name) => /create|delete|close/i.test(name))).toEqual([]);
  });

  it("leaves for Hide Tab with no tab on show before it, loading none of the workspace's unloaded tabs; the tabs stay and nothing behind it hears", async () => {
    await blank();
    expect(await run("tab.hide")).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBeNull();
    expect(host.querySelector("[data-blank-page]")).toBeNull();
    expect(held.tree.tabs.map((tab) => tab.id)).toEqual(["t-pinned", "t-file", "t-loose"]);
    expect(asked).toEqual([]);
  });

  it("leaves for Hide Tab in a workspace with no tab", async () => {
    await blank();
    held.tree = { ...held.tree, tabs: [] };
    await draw();
    expect(await run("tab.hide")).toBe(true);
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBeNull();
    expect(host.querySelector("[data-blank-page]")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("leaves for Escape with the keyboard on the page itself, not in the bar, in a workspace with no tab; Escape in a field is the field's", async () => {
    await blank();
    held.tree = { ...held.tree, tabs: [] };
    await draw();
    const field = host.querySelector<HTMLInputElement>(".cmd-bar input")!;
    await act(async () => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await act(async () => field.blur());
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBeNull();
  });

  it("leaves for nothing when the tab that was on show before it is gone since, loading no other", async () => {
    await act(async () => setOpenTab("t-loose"));
    expect(await run("tab.new")).toBe(true);
    held.tree = { ...held.tree, tabs: [pinned, file] };
    await draw();
    expect(await run("tab.hide")).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    expect(getBlankPage()).toBeNull();
    expect(getOpenTab()).toBeNull();
  });

  it("has nothing for Unload Tab or Delete Tab to act on", async () => {
    await blank();
    expect(await run("tab.close")).toBe(false);
    expect(await run("tab.delete")).toBe(false);
    expect(host.querySelector("[data-blank-page]")).not.toBeNull();
    expect(asked).toEqual([]);
  });

  it("is not shown for a workspace the tree does not have", async () => {
    await act(async () => openBlankPage("t-blank", "gone"));
    expect(host.querySelector(".cmd-stage")).toBeNull();
  });

  it.each([
    ["right after the open tab", "t-file", "t-file"],
    ["first of the temporary tabs for a pinned one", "t-pinned", ""],
  ])("comes up on Blank Tab from a tab, to make one %s", async (_where, open, after) => {
    await act(async () => setOpenTab(open));
    asked.length = 0;
    expect(await run("tab.new")).toBe(true);
    expect(getBlankPage()).toEqual({ id: expect.stringMatching(/^t-[0-9a-f]{8}$/), workspace: "w", after });
    expect(getOpenTab()).toBeNull();
    expect(host.querySelector("[data-blank-page]")).not.toBeNull();
    expect(asked.filter((name) => /create|delete|close|patch/i.test(name))).toEqual([]);
  });

  it.each([
    ["last", undefined, "tab.next", "t-pinned"],
    ["last", undefined, "tab.prev", "t-loose"],
    ["after a tab", "t-file", "tab.next", "t-loose"],
    ["after a tab", "t-file", "tab.prev", "t-file"],
    ["first of the temporary tabs", "", "tab.next", "t-file"],
    ["first of the temporary tabs", "", "tab.prev", "t-pinned"],
  ])("made %s (%s), steps on %s from that place", async (_where, after, item, target) => {
    await act(async () => openBlankPage("t-blank", "w", after));
    expect(await run(item)).toBe(true);
    expect(getOpenTab()).toBe(target);
  });

  it("reopens the last closed page", async () => {
    rememberClosed("w", "https://closed.fernway.example/");
    await blank();
    expect(await run("tab.reopen")).toBe(true);
    expect(asked).toContain("web.createTab");
  });
});

// @vitest-environment happy-dom
import { act, useState } from "react";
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

/** The box, as the fixture's Nas answers: the sidebar, its writes, the queue and the undo stack here are the app's own. */
const box = vi.hoisted(() => ({ respond: (_route: string, _body?: unknown): unknown => undefined }));
vi.mock("../../../shared/api", async (original) => {
  const patch = async (id: string, body: unknown) => box.respond(`PATCH /web/tabs/${id}`, body);
  return { ...(await original<typeof import("../../../shared/api")>()), isMeshOnline: () => true, nas: { web: { faviconUrl: () => "", tree: async () => box.respond("GET /web/tree"), patchTab: patch, moveTab: patch } } };
});
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "connected" }) }));
// The list's animations are not under test, and happy-dom cancels them noisily on unmount.
vi.mock("motion/react", async (original) => {
  const real = await original<typeof import("motion/react")>();
  const { createElement, forwardRef } = await import("react");
  const made = new Map<string, unknown>();
  const plain = new Proxy({}, {
    get: (_, tag: string) => {
      if (!made.has(tag)) {
        made.set(tag, forwardRef(({ children, ...props }: Record<string, unknown>, ref) => createElement(tag, { ...Object.fromEntries(Object.entries(props).filter(([key]) => /^(role|aria-|data-|className|title|type|on[A-Z])/.test(key) && !/^on(Animation|Layout|Exit|Pan|Tap|Hover|Drag|Viewport|Update)/.test(key))), ref }, children as never)));
      }
      return made.get(tag);
    },
  });
  return { ...real, motion: plain, AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});

import { resetUndo } from "../../../contexts/undo";
import { setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { FixtureWeb } from "../../../dev/fixtures/webTree";
import { useUndoAction } from "../../../shared/interaction/undoKeys";
import { runMenuAction } from "../../../shared/desktop/menu";
import { webOutbox } from "../data/webOutbox";
import { replayPageKey } from "../local/pageKeys";
import { WebSidebar } from "./index";

const start: NasWebTree = {
  rev: 1,
  workspaces: [fixtureWorkspace("w", "Desk", 0), fixtureWorkspace("v", "Side", 1)],
  folders: [],
  tabs: [fixtureTab("a", "w", 0, false, "A", "https://a.example/"), fixtureTab("b", "w", 1, false, "B", "https://b.example/"), fixtureTab("c", "v", 0, false, "C", "https://c.example/")],
};

function App() {
  useUndoAction();
  const [text, setText] = useState("");
  return (
    <>
      <WebSidebar />
      <input aria-label="field" value={text} onChange={(event) => setText(event.target.value)} />
      <div data-editor="" contentEditable suppressContentEditableWarning tabIndex={0} />
      <div className="xterm">
        <textarea className="xterm-helper-textarea" />
      </div>
    </>
  );
}

let web: FixtureWeb;
let root: Root;
let host: HTMLElement;
const rows = () => [...host.querySelectorAll('[role="list"][aria-label="Tabs"] [data-drop^="tab:"]')].map((row) => row.getAttribute("aria-label"));
const settled = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 10));
  await vi.waitFor(() => expect(webOutbox.pending).toBe(0));
  await new Promise((resolve) => setTimeout(resolve, 10));
});
const pointer = (target: EventTarget, type: string, x: number) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 1 }));
/** Drags the row of `tab` onto the row of `workspace`, as the mouse does. */
const drag = async (tab: string, workspace: string) => {
  const row = host.querySelector<HTMLElement>(`[aria-label="${tab}"][data-drop^="tab:"]`)!;
  const onto = host.querySelector(`[data-drop="workspace:${workspace}"]`)!;
  document.elementsFromPoint = () => [onto];
  await act(async () => (row.focus(), pointer(row, "pointerdown", 0)));
  await act(async () => pointer(window, "pointermove", 40));
  await act(async () => pointer(window, "pointerup", 40));
};
/** Cmd+Z as the app gets it: the menu item's action, never a key event. `pressed` keeps two presses from being read as one. */
let pressed = 0;
const pressUndo = () => act(async () => void runMenuAction("edit.undo", undefined, (pressed += 1000)));

beforeEach(async () => {
  localStorage.clear();
  web = new FixtureWeb(structuredClone(start));
  box.respond = (route, body) => structuredClone(web.respond(route, body, "normal"));
  resetUndo();
  setOpenTab(null);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(rows()).toEqual(["a.example", "b.example"]));
});
afterEach(async () => {
  await settled();
  act(() => root.unmount());
  host.remove();
});

describe("Cmd+Z after dragging a tab onto another workspace", () => {
  it.each([["before the box has answered", false], ["once the box has given the tab a new id", true]])("brings its row back where it was, %s, with the keyboard wherever the row left it", async (_when, wait) => {
    await drag("a.example", "v");
    expect(rows()).toEqual(["b.example"]);
    if (wait) await settled();
    await pressUndo();
    expect(rows()).toEqual(["a.example", "b.example"]);
    await settled();
    expect(rows()).toEqual(["a.example", "b.example"]);
  });

  it("takes it back when a page hands the key over, as one does that has no use for it", async () => {
    await drag("a.example", "v");
    await settled();
    await act(async () => replayPageKey("mod+z"));
    expect(rows()).toEqual(["a.example", "b.example"]);
  });

  it.each([["a text field", "input[aria-label=field]", 1], ["an editor", "[data-editor]", 1], ["a terminal", ".xterm-helper-textarea", 0]])("leaves it to %s that has the keyboard, and the move stands", async (_what, selector, textUndos) => {
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;
    document.queryCommandEnabled = () => true;
    await drag("a.example", "v");
    await settled();
    const target = host.querySelector<HTMLElement>(selector)!;
    target.focus();
    // Typed in after the move: the typing is the last thing done, and the key is its own.
    await act(async () => void target.dispatchEvent(new Event("input", { bubbles: true })));
    await pressUndo();
    expect(execCommand).toHaveBeenCalledTimes(textUndos);
    expect(rows()).toEqual(["b.example"]);
  });

  it("takes the move back from a text field whose typing came before it", async () => {
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;
    document.queryCommandEnabled = () => true;
    const field = host.querySelector<HTMLElement>("input[aria-label=field]")!;
    await act(async () => void field.dispatchEvent(new Event("input", { bubbles: true })));
    await drag("a.example", "v");
    await settled();
    field.focus();
    await pressUndo();
    expect(execCommand).not.toHaveBeenCalled();
    expect(rows()).toEqual(["a.example", "b.example"]);
  });
});

// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "../../../types/hath";
import { getToasts, resetToasts } from "../../../contexts/toasts";
import { haltSentence, HelperTasks, type SheetTask } from "./HelperTasks";
import { installContextMenu, type ContextRequest } from "../../../shared/interaction/contextMenu";
import type { Action } from "../../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-11-09T12:00:00.000Z");

/** A helper task in `status`. */
function task(hex: string, status: AgentTask["status"]): SheetTask {
  return { task: { id: `task/browser/${hex}`, kind: "browser", status, purpose: `Purpose ${hex}`, current: "example.com", last_activity: "2026-11-09T11:58:00.000Z" }, question: "" };
}

let host: HTMLElement;
let root: Root;
let menu: ContextRequest | null;
let stopMenu: () => void;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  menu = null;
  stopMenu = installContextMenu((request) => (menu = request));
});

afterEach(() => {
  stopMenu();
  act(() => root.unmount());
  host.remove();
  resetToasts();
});

/** Draws the tasks with `onHalt`. */
function render(tasks: SheetTask[], onHalt: (id: string) => Promise<void>) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <HelperTasks owner="finance-specialist" tasks={tasks} onHalt={onHalt} now={NOW} />
      </QueryClientProvider>,
    ),
  );
}

/** The button whose text is `text`. */
function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
  if (found === undefined) {
    throw new Error(`no button ${text}`);
  }
  return found;
}

/** Right-clicks the row of the task `hex` and returns its menu's labels. */
function rightClick(hex: string): Action[] {
  menu = null;
  const row = [...host.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.includes(`Purpose ${hex}`))!;
  act(() => {
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
  });
  const opened = menu as ContextRequest | null;
  return (opened?.actions ?? []).filter((entry): entry is Action => entry !== "separator");
}

/** Chooses Stop task from the row of the task `hex`. */
function chooseStop(hex: string) {
  const stop = rightClick(hex).find((action) => action.id === "task.stop")!;
  act(() => void stop.run());
}

/** Waits for pending promises to settle inside act. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("HelperTasks", () => {
  it("has no Stop button in the rows; Stop task is in the right-click menu of tasks that can still be stopped", () => {
    render([task("a", "working"), task("d", "asking"), task("e", "paused")], vi.fn());
    expect([...host.querySelectorAll("button")].some((candidate) => /stop/i.test(`${candidate.textContent} ${candidate.getAttribute("aria-label") ?? ""}`))).toBe(false);
    for (const hex of ["a", "d", "e"]) {
      expect(rightClick(hex).map((action) => action.label)).toEqual(["Open live view", "Copy task id", "Stop task"]);
    }
    render([task("f", "idle")], vi.fn());
    expect(rightClick("f").map((action) => action.label)).toEqual(["Open live view", "Copy task id", "Stop task"]);
  });

  it("offers the menu from the keyboard too: Shift+F10 on the focused row", () => {
    render([task("a", "working")], vi.fn());
    const row = [...host.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.includes("Purpose a"))!;
    act(() => {
      row.focus();
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect((menu?.actions ?? []).some((entry) => entry !== "separator" && entry.id === "task.stop")).toBe(true);
  });

  it("lists only the active tasks while any is active, with no toggle for the rest", () => {
    render([task("a", "working"), task("b", "asleep"), task("c", "idle")], vi.fn());
    expect(host.textContent).toContain("Purpose a");
    expect(host.textContent).not.toContain("Purpose b");
    expect(host.textContent).not.toContain("Purpose c");
    expect(host.textContent).toContain("1 active");
    expect([...host.querySelectorAll("button")].some((candidate) => /show|hide/i.test(candidate.textContent ?? ""))).toBe(false);
  });

  it("lists only the idle tasks when none is active, never the asleep or stopped ones", () => {
    render([task("b", "asleep"), task("c", "stopped"), task("f", "idle")], vi.fn());
    expect(host.textContent).toContain("Purpose f");
    expect(host.textContent).not.toContain("Purpose b");
    expect(host.textContent).not.toContain("Purpose c");
    expect(host.textContent).toContain("1 idle");
    expect([...host.querySelectorAll("button")].some((candidate) => /show|hide/i.test(candidate.textContent ?? ""))).toBe(false);
  });

  it("draws no card at all when every task is asleep or stopped, or there are none", () => {
    render([task("b", "asleep"), task("c", "asleep")], vi.fn());
    expect(host.textContent).toBe("");
    render([task("b", "asleep"), task("c", "stopped")], vi.fn());
    expect(host.textContent).toBe("");
    render([], vi.fn());
    expect(host.textContent).toBe("");
  });

  it("asks before stopping, and Keep leaves the task running", () => {
    const onHalt = vi.fn(() => Promise.resolve());
    render([task("a", "working")], onHalt);
    chooseStop("a");
    expect(onHalt).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Stop this task?");
    act(() => button("Keep").click());
    expect(host.textContent).not.toContain("Stop this task?");
    expect(onHalt).not.toHaveBeenCalled();
  });

  it("halts the task by its full address once confirmed", async () => {
    const onHalt = vi.fn(() => Promise.resolve());
    render([task("a", "working")], onHalt);
    chooseStop("a");
    act(() => button("Stop").click());
    await settle();
    expect(onHalt).toHaveBeenCalledWith("task/browser/a");
    expect(host.textContent).not.toContain("Stop this task?");
    expect(getToasts()).toHaveLength(0);
  });

  it("toasts a refused halt in plain words", async () => {
    const onHalt = vi.fn(() => Promise.reject(new Error('HTTP 409 POST /halt: {"error":{"type":"task_conflict"}}')));
    render([task("a", "working")], onHalt);
    chooseStop("a");
    act(() => button("Stop").click());
    await settle();
    const [toast] = getToasts();
    expect(toast).toMatchObject({ tone: "error", body: "The task changed while stopping it; try again." });
  });
});

describe("haltSentence", () => {
  it("turns Hath's error codes into plain sentences", () => {
    expect(haltSentence(new Error('HTTP 404 POST http://hath.dadi/x: {"error":{"type":"task_not_found"}}'))).toBe("That task no longer exists.");
    expect(haltSentence(new Error("HTTP 409 POST x: task_conflict"))).toBe("The task changed while stopping it; try again.");
    expect(haltSentence(new Error("HTTP 502 POST x: nas down"))).toBe("Nas did not answer, so the task was not stopped.");
  });
});

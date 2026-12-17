// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentTask } from "../../../types/hath";
import { getTakeover, setTakeover } from "../../../contexts/takeover";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import type { NasTask } from "../../api/nas";
import { getToasts, resetToasts } from "../../../contexts/toasts";
import { TaskRow } from "./TaskRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

/** A helper task in `status`. */
function task(status: AgentTask["status"]): AgentTask {
  return { id: "task/browser/3f2a91", kind: "browser", status, purpose: "Read the statement", current: "chase.com", last_activity: "2026-11-09T11:58:00.000Z" };
}

/** The Nas task list the rows resolve a click against: a browser run working in agent tab t9, and a terminal. */
const NAS_TASKS = [
  { task: "task/browser/3f2a91", kind: "browser", id: "3f2a91", status: "working", tab: "t9" },
  { task: "task/terminal/c5728f", kind: "terminal", id: "c5728f", status: "working", resource: "t3" },
] as unknown as NasTask[];

let host: HTMLElement;
let root: Root;
const client = new QueryClient();
client.setQueryData(["nas", "tasks"], NAS_TASKS);

/** Draws the row inside the query client every row opens its task through. */
function render(row: React.ReactNode) {
  act(() => root.render(<QueryClientProvider client={client}>{row}</QueryClientProvider>));
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setTakeover(null);
  setOpenTab(null);
  resetToasts();
});

describe("TaskRow", () => {
  it("opens a browser run's tab in the page region on a click, with no preview or dropdown in the row", async () => {
    render(<TaskRow task={task("working")} owner="finance-specialist" showOwner />);
    expect(host.querySelector("canvas, pre, [aria-expanded]")).toBeNull();
    await act(async () => host.querySelector("button")!.click());
    expect(getOpenTab()).toBe("t9");
    expect(getTakeover()).toBeNull();
  });

  it("leaves a sleeping task's row inert: no modal, no toast, aria-disabled, no hover affordance, and says it is asleep", () => {
    render(<TaskRow task={task("asleep")} owner="finance-specialist" showOwner />);
    const row = host.querySelector("button")!;
    act(() => row.click());
    expect(getTakeover()).toBeNull();
    expect(getToasts()).toHaveLength(0);
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.className).toContain("cursor-default");
    expect(row.className).not.toContain("ui-hover-fill");
    expect(host.textContent).toContain("Asleep since");
  });

  it("opens a terminal task's modal on a click", async () => {
    render(<TaskRow task={{ ...task("working"), id: "task/terminal/c5728f", kind: "terminal" }} owner="coding-manager" showOwner />);
    await act(async () => host.querySelector("button")!.click());
    expect(getTakeover()).toBe("task/terminal/c5728f");
    expect(getOpenTab()).toBeNull();
  });

  it("keeps a live task's row clickable", () => {
    render(<TaskRow task={task("idle")} owner="finance-specialist" showOwner />);
    const row = host.querySelector("button")!;
    expect(row.getAttribute("aria-disabled")).toBeNull();
    expect(row.className).toContain("ui-hover-fill");
  });
});

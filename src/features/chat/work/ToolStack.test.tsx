// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTool } from "../../agents/sessions";
import { ToolList } from "./ToolList";
import { stackWidth, ToolStack, toolX } from "./ToolStack";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-12-24T12:00:00Z");
const tool = (index: number, kind: "browser" | "terminal", active: boolean): AgentTool => ({
  key: kind === "browser" ? `tab:t${index}` : `task/terminal/${index}`,
  kind,
  name: `Tool ${index}`,
  detail: "example.com",
  active,
  status: active ? "working" : "idle",
  at: new Date(NOW - index * 60_000).toISOString(),
  target: kind === "browser" ? { kind: "tab", id: `t${index}` } : { kind: "task", address: `task/terminal/${index}` },
});
const tools = (count: number) => Array.from({ length: count }, (_, index) => tool(index, index % 2 === 0 ? "browser" : "terminal", index < 2));

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const items = () => [...host.querySelectorAll<HTMLButtonElement>(".tool-stack__item")];

describe("ToolStack", () => {
  it("draws nothing for no tools, an icon button for each up to the cap, and a count for the rest", () => {
    act(() => root.render(<ToolStack tools={[]} spread={false} onSpread={() => undefined} onOpen={() => undefined} now={NOW} />));
    expect(host.querySelector(".tool-stack")).toBeNull();
    act(() => root.render(<ToolStack tools={tools(9)} spread={false} onSpread={() => undefined} onOpen={() => undefined} now={NOW} />));
    expect(items().map((item) => item.getAttribute("aria-label"))).toEqual(["Open tab: Tool 0, working", "Open terminal: Tool 1, working", "Open tab: Tool 2, idle · 2m", "Open terminal: Tool 3, idle · 3m"]);
    expect(host.querySelector(".tool-stack__more")?.textContent).toBe("+5");
    expect(host.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("9 tabs and terminals");
    expect([...host.querySelectorAll("[data-tool-state]")].map((slot) => slot.getAttribute("data-tool-state"))).toEqual(["active", "active", "idle", "idle"]);
  });

  it("opens the pressed tool and keeps the press from the pill under it", () => {
    const onOpen = vi.fn();
    const onPill = vi.fn();
    act(() =>
      root.render(
        <div onClick={onPill}>
          <ToolStack tools={tools(3)} spread onSpread={() => undefined} onOpen={onOpen} now={NOW} />
        </div>,
      ),
    );
    act(() => items()[1]!.click());
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: "task/terminal/1" }));
    expect(onPill).not.toHaveBeenCalled();
  });

  it("spreads when the pointer or keyboard focus arrives", () => {
    const onSpread = vi.fn();
    act(() => root.render(<ToolStack tools={tools(3)} spread={false} onSpread={onSpread} onOpen={() => undefined} now={NOW} />));
    act(() => items()[0]!.focus());
    expect(onSpread).toHaveBeenLastCalledWith(true);
  });

  it("stays small shut and gives each icon its own place spread", () => {
    expect([1, 3, 5].map((count) => stackWidth(count, false))).toEqual([13, 23, 33]);
    expect(stackWidth(5, true)).toBe(101);
    expect(stackWidth(0, false)).toBe(0);
    expect(toolX(2, false)).toBe(10);
  });
});

describe("ToolList", () => {
  it("lists four tools then folds the rest behind Show more, and opens the pressed row", () => {
    const onOpen = vi.fn();
    act(() => root.render(<ToolList tools={tools(9)} onOpen={onOpen} now={NOW} />));
    expect(host.querySelectorAll(".tool-row")).toHaveLength(4);
    expect(host.querySelector(".work-status__head")?.textContent).toBe("Tabs and terminals9");
    act(() => host.querySelector<HTMLButtonElement>(".tool-rows__more")!.click());
    expect(host.querySelectorAll(".tool-row")).toHaveLength(9);
    act(() => host.querySelectorAll<HTMLButtonElement>(".tool-row")[8]!.click());
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: "tab:t8" }));
  });

  it("names itself for what it holds and shows five rows whole", () => {
    act(() => root.render(<ToolList tools={[tool(0, "terminal", true)]} onOpen={() => undefined} now={NOW} />));
    expect(host.querySelector("[data-tool-list]")?.getAttribute("aria-label")).toBe("Terminals");
    act(() => root.render(<ToolList tools={tools(5)} onOpen={() => undefined} now={NOW} />));
    expect(host.querySelectorAll(".tool-row")).toHaveLength(5);
  });
});

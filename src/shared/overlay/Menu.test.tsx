// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MenuSurface } from "./Menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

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

describe("MenuSurface", () => {
  it("draws a choice's count at its row's end and checks the chosen one", () => {
    act(() =>
      root.render(
        <MenuSurface
          onChosen={vi.fn()}
          actions={[
            { id: "all", label: "Everything", icon: "graph", selected: true, count: 320, run: vi.fn() },
            { id: "people", label: "People", icon: "people", count: 72, run: vi.fn() },
          ]}
        />,
      ),
    );
    const rows = [...host.querySelectorAll('[role="menuitem"]')];
    expect(rows.map((row) => row.textContent)).toEqual(["Everything320", "People72"]);
    expect(rows[0]!.classList.contains("hl-on")).toBe(true);
    expect(rows[1]!.classList.contains("hl-on")).toBe(false);
  });

  it("asks once in the row itself before something that cannot be taken back, and lets go when another row is reached", () => {
    const run = vi.fn();
    const chosen = vi.fn();
    act(() =>
      root.render(
        <MenuSurface
          onChosen={chosen}
          actions={[
            { id: "rename", label: "Rename", icon: "pencil", run: vi.fn() },
            { id: "delete", label: "Delete workspace", icon: "trash", destructive: true, confirm: "Press again to erase it", run },
          ]}
        />,
      ),
    );
    const del = () => host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1]!;
    act(() => del().click());
    expect(run).not.toHaveBeenCalled();
    expect(chosen).not.toHaveBeenCalled();
    expect(del().textContent).toContain("Press again to erase it");
    expect(del().hasAttribute("data-armed")).toBe(true);
    act(() => host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[0]!.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(del().hasAttribute("data-armed")).toBe(false);
    act(() => del().click());
    act(() => del().click());
    expect(chosen).toHaveBeenCalledTimes(1);
  });
});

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
            { id: "all", label: "Everything", selected: true, count: 320, run: vi.fn() },
            { id: "people", label: "People", count: 72, run: vi.fn() },
          ]}
        />,
      ),
    );
    const rows = [...host.querySelectorAll('[role="menuitem"]')];
    expect(rows.map((row) => row.textContent)).toEqual(["Everything320", "People72"]);
    expect(rows[0]!.classList.contains("hl-on")).toBe(true);
    expect(rows[1]!.classList.contains("hl-on")).toBe(false);
  });
});

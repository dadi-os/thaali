// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const copyText = vi.hoisted(() => vi.fn(async (_text: string) => undefined));
vi.mock("../../shared/desktop/clipboard", () => ({ copyText }));

import { CopyValue } from "./CopyValue";
import { TooltipHost } from "../../shared/overlay/Tooltip";
import { installTooltips, TOOLTIP_DELAY_MS } from "../../shared/interaction/tooltip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;
let stopTooltips: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  stopTooltips = installTooltips();
  copyText.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  stopTooltips();
  host.remove();
  vi.useRealTimers();
});

const tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? "";

describe("CopyValue", () => {
  it("shows the address after a rest on it, copies it on click and says Copied for a moment", async () => {
    act(() =>
      root.render(
        <>
          <CopyValue label="Wells Hall · room 220" text="619 Red Cedar Rd, East Lansing" noun="address" />
          <TooltipHost />
        </>,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Copy address"]')!;
    act(() => {
      button.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    });
    expect(tip()).toBe("");
    await act(async () => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    });
    expect(tip()).toContain("619 Red Cedar Rd");
    await act(async () => {
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
      button.click();
    });
    expect(copyText).toHaveBeenCalledWith("619 Red Cedar Rd, East Lansing");
    expect(tip()).toContain("Copied");
    await act(async () => {
      vi.advanceTimersByTime(1_600);
    });
    expect(tip()).toContain("619 Red Cedar Rd");
  });

  it("is plain text when the place has no address", () => {
    act(() => root.render(<CopyValue label="Home" text={null} noun="address" />));
    expect(host.querySelector("button")).toBeNull();
    expect(host.textContent).toBe("Home");
  });
});

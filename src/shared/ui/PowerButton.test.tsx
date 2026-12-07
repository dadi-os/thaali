// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { PowerGlass, glyphSize } from "./PowerButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The standard power glyph: an open circle and the vertical stroke. */
const POWER_PATH = "M12 3v9M6.4 7.2a8 8 0 1011.2 0";

function draw(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => createRoot(host).render(node));
  return host;
}

describe("PowerGlass", () => {
  it("draws the standard power glyph, at a size that stays crisp in the 22 px rail button", () => {
    const host = draw(<PowerGlass label="Power off dadi" on size={22} onClick={() => undefined} />);
    const svg = host.querySelector("button svg")!;
    expect(svg.querySelector("path")?.getAttribute("d")).toBe(POWER_PATH);
    expect(Number(svg.getAttribute("width"))).toBeGreaterThanOrEqual(14);
    expect(glyphSize(112)).toBe(48);
    expect(glyphSize(22) % 2).toBe(0);
  });

  it("names itself, carries on and off, and is pressable", () => {
    const press = vi.fn();
    const host = draw(<PowerGlass label="Connect to dadi" on={false} size={112} onClick={press} />);
    const button = host.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Connect to dadi");
    expect(button.hasAttribute("data-on")).toBe(false);
    act(() => button.click());
    expect(press).toHaveBeenCalledTimes(1);
    expect(draw(<PowerGlass label="Power off dadi" on />).querySelector("button")!.hasAttribute("data-on")).toBe(true);
  });
});

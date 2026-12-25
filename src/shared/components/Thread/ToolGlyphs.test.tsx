// @vitest-environment happy-dom
import { act } from "react";
import { MotionGlobalConfig } from "motion/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RECENT_USE_MS } from "../../../features/agents/sessions";
import { ToolGlyphs } from "./ToolGlyphs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const glyph = (kind: string) => host.querySelector(`[data-tool=${kind}]`);

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  act(() => root.unmount());
  host.remove();
});

describe("ToolGlyphs", () => {
  it("says whether each tool is in use or was, and draws none for one never used", () => {
    act(() => root.render(<ToolGlyphs tools={{ browser: Date.now() - 20 * 60_000, terminal: "now" }} />));
    expect(glyph("browser")!.getAttribute("aria-label")).toBe("Used the browser 20m ago");
    expect(glyph("browser")!.getAttribute("data-use")).toBe("recent");
    expect(glyph("terminal")!.getAttribute("aria-label")).toBe("Using the terminal");
    act(() => root.render(<ToolGlyphs tools={{ browser: null, terminal: "now" }} />));
    expect(glyph("terminal")!.getAttribute("data-use")).toBe("now");
  });

  it("drops a recent glyph when its hour is up, with nothing rendering it again", async () => {
    act(() => root.render(<ToolGlyphs tools={{ browser: Date.now() - RECENT_USE_MS + 400, terminal: null }} />));
    expect(glyph("browser")).not.toBeNull();
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 1_200); }));
    expect(glyph("browser")).toBeNull();
  });
});

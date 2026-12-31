// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROGRESS } from "../../../shared/motion";
import { ProgressLine, useProgress, type Progress } from "./progress";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
let shown: Progress | null = null;
function Probe({ active, measured }: { active: boolean; measured: number | null }) {
  shown = useProgress(active, measured);
  return <ProgressLine progress={shown} words="Loading" />;
}
const draw = (active: boolean, measured: number | null = null) => act(() => root.render(<Probe active={active} measured={measured} />));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  shown = null;
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("the bar's progress", () => {
  it("shows nothing until the work has lasted, and nothing at all for work that ends sooner", async () => {
    draw(true);
    await pass(PROGRESS.waitMs - 1);
    expect(shown).toBeNull();
    draw(false);
    await pass(PROGRESS.waitMs + PROGRESS.stepMs + PROGRESS.doneMs);
    expect(shown).toBeNull();
    expect(host.querySelector("[role=progressbar]")).toBeNull();
  });

  it("with no figure starts low and covers a share of what is left at each step, never reaching the ceiling", async () => {
    draw(true);
    await pass(PROGRESS.waitMs);
    expect(shown).toEqual({ value: PROGRESS.from, done: false });
    await pass(PROGRESS.stepMs);
    const first = PROGRESS.from + (PROGRESS.ceiling - PROGRESS.from) * PROGRESS.gain;
    expect(shown!.value).toBeCloseTo(first);
    await pass(PROGRESS.stepMs);
    expect(shown!.value).toBeCloseTo(first + (PROGRESS.ceiling - first) * PROGRESS.gain);
    let last = shown!.value;
    for (let step = 0; step < 100; step += 1) {
      await pass(PROGRESS.stepMs);
      expect(shown!.value).toBeGreaterThanOrEqual(last);
      expect(shown!.value).toBeLessThan(PROGRESS.ceiling);
      last = shown!.value;
    }
  });

  it("with a figure shows the figure and never moves back", async () => {
    draw(true, 0.4);
    await pass(PROGRESS.waitMs);
    expect(shown!.value).toBe(0.4);
    draw(true, 0.7);
    await pass(PROGRESS.stepMs);
    expect(shown!.value).toBe(0.7);
    draw(true, 0.5);
    await pass(PROGRESS.stepMs * 3);
    expect(shown!.value).toBe(0.7);
    const line = host.querySelector("[role=progressbar]")!;
    expect([line.getAttribute("aria-label"), line.getAttribute("aria-valuenow")]).toEqual(["Loading", "70"]);
  });

  it("fills when the work ends and is gone a moment later", async () => {
    draw(true);
    await pass(PROGRESS.waitMs);
    draw(false);
    expect(shown).toEqual({ value: 1, done: true });
    expect(host.querySelector("[role=progressbar]")!.hasAttribute("data-done")).toBe(true);
    await pass(PROGRESS.doneMs - 1);
    expect(shown).not.toBeNull();
    await pass(1);
    expect(shown).toBeNull();
    expect(host.querySelector("[role=progressbar]")).toBeNull();
  });
  it("follows a figure the work reports the moment it comes, never moves back, and fills when the work ends", async () => {
    draw(true, 0.1);
    await pass(PROGRESS.waitMs);
    expect(shown).toEqual({ value: 0.1, done: false });
    draw(true, 0.62);
    expect(shown).toEqual({ value: 0.62, done: false });
    draw(true, 0.4);
    await pass(PROGRESS.stepMs * 3);
    expect(shown).toEqual({ value: 0.62, done: false });
    draw(false, null);
    expect(shown).toEqual({ value: 1, done: true });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resumeTask = vi.fn();
vi.mock("../../../shared/api", () => ({ nas: { resumeTask: (...args: unknown[]) => resumeTask(...args) } }));

import { IDLE_RETURN_MS, handBack, noteTyped } from "./handBack";

beforeEach(() => {
  vi.useFakeTimers();
  resumeTask.mockReset().mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe("handing a helper's shell back", () => {
  it("tells the helper what was typed, once", async () => {
    noteTyped("a1", "ls\r");
    await handBack("a1");
    expect(resumeTask).toHaveBeenCalledWith({ kind: "terminal", id: "a1" }, "Ankur took over this terminal and ran: `ls`.");
    await handBack("a1");
    expect(resumeTask).toHaveBeenLastCalledWith({ kind: "terminal", id: "a1" }, undefined);
  });

  it("keeps the record when Nas refuses the hand back", async () => {
    noteTyped("a2", "pwd\r");
    resumeTask.mockRejectedValueOnce(new Error("busy"));
    await expect(handBack("a2")).rejects.toThrow("busy");
    await handBack("a2");
    expect(resumeTask).toHaveBeenLastCalledWith({ kind: "terminal", id: "a2" }, "Ankur took over this terminal and ran: `pwd`.");
  });

  it("hands back by itself after the idle time, counted from the last key", async () => {
    noteTyped("a3", "ls\r");
    await vi.advanceTimersByTimeAsync(IDLE_RETURN_MS - 1000);
    noteTyped("a3", "pwd\r");
    await vi.advanceTimersByTimeAsync(IDLE_RETURN_MS - 1000);
    expect(resumeTask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(resumeTask).toHaveBeenCalledWith({ kind: "terminal", id: "a3" }, "Ankur took over this terminal and ran: `ls`, `pwd`.");
  });
});

import { describe, expect, it } from "vitest";
import type { NasWebTab } from "../../../types/nas";
import { helperOf, helperTask, isWorking } from "./helper";

const tab = (extra: Partial<NasWebTab>) => ({ id: "t-a0000015", kind: "terminal", ...extra }) as NasWebTab;

describe("helper state of a terminal tab", () => {
  it("is read from the shell's live state and only for a terminal", () => {
    expect(helperOf(tab({ terminal: { alive: true, busy: false, helper: "asking" } }))).toBe("asking");
    expect(helperOf(tab({ terminal: { alive: true, busy: false } }))).toBeNull();
    expect(helperOf(tab({ kind: "web", terminal: { alive: true, busy: false, helper: "working" } }))).toBeNull();
  });

  it("works while a helper acts, in a page or a shell, and not when it waits", () => {
    expect(isWorking(tab({ terminal: { alive: true, busy: true, helper: "working" } }))).toBe(true);
    expect(isWorking(tab({ terminal: { alive: true, busy: false, helper: "idle" } }))).toBe(false);
    expect(isWorking(tab({ kind: "web", driving: { task: "task/browser/1", since: "", instruction: "" } }))).toBe(true);
  });

  it("names the task of a helper's shell", () => {
    expect(helperTask(tab({ terminal: { alive: true, busy: false, helper: "idle" } }))).toBe("a0000015");
    expect(helperTask(tab({ id: "t-1b2c3d4e", terminal: { alive: true, busy: false } }))).toBeNull();
  });
});

// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionGlobalConfig } from "motion/react";
import { BranchPanel } from "./BranchPanel";
import { Peek, type PeekActions } from "./Peek";
import { indexStatus } from "./status";
import { ApiError } from "../../../../shared/api/errors";
import type { NasGitBranches } from "../../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const root = "/home/dadi/app";
const git = indexStatus({
  root,
  branch: "rooms",
  head: "3f2a9c1d4e5b6a79",
  upstream: "origin/rooms",
  ahead: 2,
  behind: 0,
  detached: false,
  state: "merge",
  truncated: false,
  files: [
    { path: "src/main.go", index: ".", worktree: "M" },
    { path: "src/old.go", index: ".", worktree: "D" },
  ],
});
const at = { x: 400, y: 40, radius: 0 };

let mounted: Root | null = null;
async function mount(element: React.ReactElement): Promise<void> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  mounted = createRoot(host);
  await act(async () => mounted!.render(element));
}
afterEach(async () => {
  await act(async () => mounted?.unmount());
  document.body.innerHTML = "";
});

const panel = () => document.querySelector("[role=dialog]");

/** A peek on a box that offers no staging. */
const QUIET: PeekActions = { staging: null, onStage: () => undefined, onRevert: () => undefined, busy: false, failure: null };

describe("the branch panel", () => {
  it("is not there until the branch is pressed", async () => {
    await mount(<BranchPanel git={git} anchor={null} onOpen={() => undefined} onClose={() => undefined} />);
    expect(panel()).toBeNull();
  });

  it("says the branch, its commit, where it stands and what git is doing", async () => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} onClose={() => undefined} />);
    const text = panel()!.textContent!;
    expect(text).toContain("rooms");
    expect(text).toContain("3f2a9c1");
    expect(text).not.toContain("3f2a9c1d");
    expect(text).toContain("2 commits ahead of origin/rooms");
    expect(text).toContain("A merge is in progress");
    expect(text).toContain("2 changed since the last commit");
  });

  it("lists each changed file as a button that closes the panel and shows the file", async () => {
    const onOpen = vi.fn();
    const onClose = vi.fn();
    await mount(<BranchPanel git={git} anchor={at} onOpen={onOpen} onClose={onClose} />);
    const rows = [...panel()!.querySelectorAll("li button")];
    expect(rows.map((row) => row.textContent)).toEqual(["Mmain.gosrc", "Dold.gosrc"]);
    await act(async () => (rows[1] as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(`${root}/src/old.go`);
  });

  it("offers no switching on a box that cannot, and nothing that commits, pushes or discards", async () => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} onClose={() => undefined} />);
    const names = [...panel()!.querySelectorAll("button")].map((button) => button.textContent!.toLowerCase());
    expect(names.filter((name) => /close|done|commit|push|pull|switch|revert|discard|checkout/.test(name))).toEqual([]);
  });

  it("says so when nothing is changed", async () => {
    await mount(<BranchPanel git={{ ...git, files: new Map(), state: "none" }} anchor={at} onOpen={() => undefined} onClose={() => undefined} />);
    expect(panel()!.textContent).toContain("Nothing changed since the last commit");
    expect(panel()!.querySelector("li")).toBeNull();
  });
});

const BRANCHES: NasGitBranches = {
  root,
  current: "rooms",
  local: [
    { name: "rooms", head: "3f2a9c1", upstream: "origin/rooms", ahead: 2, at: 3 },
    { name: "main", head: "9b04e7d", upstream: "origin/main", behind: 1, at: 2 },
  ],
  remote: [
    { name: "origin/rooms", head: "3f2a9c1", at: 3 },
    { name: "origin/main", head: "9b04e7d", at: 2 },
    { name: "origin/release", head: "77e6d5c", at: 1 },
  ],
  truncated: false,
};

describe("switching branches from the branch panel", () => {
  const radio = (name: string) => [...panel()!.querySelectorAll<HTMLElement>("[role=radio]")].find((one) => one.textContent === name)!;
  const rows = () => [...panel()!.querySelectorAll<HTMLButtonElement>("ul[aria-label$=branches] button")];
  const type = async (text: string) => {
    const field = panel()!.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const open = async (onSwitch: (branch: string, remote: boolean) => Promise<void>, onClose = () => undefined) => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} branches={BRANCHES} onSwitch={onSwitch} onClose={onClose} />);
    await act(async () => radio("Branches").click());
  };

  it("is not offered while the branches are unknown or the box cannot switch", async () => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} branches={null} onSwitch={async () => undefined} onClose={() => undefined} />);
    expect(panel()!.querySelector("[role=radiogroup]")).toBeNull();
  });

  it("lists local branches and the remote ones no local branch follows; the one the work is on is not a button", async () => {
    await open(async () => undefined);
    expect(rows().map((row) => row.textContent)).toEqual(["main↓1", "origin/release"]);
    expect(panel()!.querySelector("[aria-current]")!.textContent).toBe("roomsOn it");
  });

  it("finds a branch by typing and switches to it, then closes", async () => {
    const onSwitch = vi.fn(async () => undefined);
    const onClose = vi.fn();
    await open(onSwitch, onClose);
    await type("REL");
    expect(rows().map((row) => row.textContent)).toEqual(["origin/release"]);
    await act(async () => rows()[0]!.click());
    expect(onSwitch).toHaveBeenCalledWith("origin/release", true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await type("zzz");
    expect(panel()!.textContent).toContain("No branch by that name");
  });

  it("says git's refusal in git's words and stays open", async () => {
    const refused = new ApiError('HTTP 409: {"error":{"type":"git_refused","message":"error: Your local changes to the following files would be overwritten by checkout:\\n\\tsrc/main.go\\nPlease commit your changes or stash them before you switch branches.\\nAborting"}}', "http://nas.dadi", "r", 409);
    const onClose = vi.fn();
    await open(() => Promise.reject(refused), onClose);
    await act(async () => rows()[0]!.click());
    expect(panel()!.querySelector("[role=alert]")!.textContent).toBe("error: Your local changes to the following files would be overwritten by checkout:\n  src/main.go\nPlease commit your changes or stash them before you switch branches.\nAborting");
    expect(onClose).not.toHaveBeenCalled();
    expect(rows()[0]!.disabled).toBe(false);
  });
});

describe("a gutter bar's peek", () => {
  const sides = () => [...panel()!.querySelectorAll("section")].map((side) => [side.getAttribute("aria-label"), side.querySelector("pre")!.textContent]);

  it("shows a changed stretch before and now", async () => {
    await mount(<Peek peek={{ hunk: { kind: "modified", start: 8, count: 2, old_start: 7, old_count: 1, removed: ["const slot = 30;"] }, now: ["const slot = 45;", "const late = true;"], top: 100, left: 300, chosen: null }} actions={QUIET} onShow={() => undefined} onClose={() => undefined} />);
    expect(sides()).toEqual([
      ["Before", "const slot = 30;"],
      ["Now", "const slot = 45;\nconst late = true;"],
    ]);
    expect(panel()!.textContent).toContain("Before · 1 line");
    expect(panel()!.textContent).toContain("Now · 2 lines");
  });

  it("shows one side when lines were only added or only removed", async () => {
    await mount(<Peek peek={{ hunk: { kind: "deleted", start: 14, count: 0, old_start: 13, old_count: 1, removed: ["// retired"] }, now: [], top: 100, left: 300, chosen: null }} actions={QUIET} onShow={() => undefined} onClose={() => undefined} />);
    expect(sides()).toEqual([["Before", "// retired"]]);
  });

  it("offers Stage, Unstage or both by how much is staged, and says which lines are chosen", async () => {
    const onStage = vi.fn();
    const onRevert = vi.fn();
    const hunk = { kind: "added" as const, start: 3, count: 2, old_start: 2 };
    const names = () => [...panel()!.querySelectorAll("button")].map((button) => button.textContent);
    const show = (staging: PeekActions["staging"], chosen: { start: number; count: number } | null = null, more: Partial<PeekActions> = {}) =>
      mount(<Peek peek={{ hunk, now: ["a", "b"], top: 100, left: 300, chosen }} actions={{ ...QUIET, staging, onStage, onRevert, ...more }} onShow={() => undefined} onClose={() => undefined} />);
    await show({ state: "none", stage: "P", unstage: null });
    expect(names()).toEqual(["Stage", "Revert", "Show all changes"]);
    await act(async () => panel()!.querySelectorAll("button")[0]!.click());
    expect(onStage).toHaveBeenCalledWith("P", false);
    await act(async () => panel()!.querySelectorAll("button")[1]!.click());
    expect(onRevert).toHaveBeenCalledTimes(1);
    await act(async () => mounted?.unmount());
    document.body.innerHTML = "";
    await show({ state: "all", stage: null, unstage: "U" });
    expect(names()).toEqual(["Unstage", "Revert", "Show all changes"]);
    expect(panel()!.textContent).toContain("Staged");
    await act(async () => panel()!.querySelectorAll("button")[0]!.click());
    expect(onStage).toHaveBeenLastCalledWith("U", true);
    await act(async () => mounted?.unmount());
    document.body.innerHTML = "";
    await show({ state: "part", stage: "P", unstage: "U" }, { start: 4, count: 1 }, { failure: "the file has changed", busy: true });
    expect(names()).toEqual(["Stage", "Unstage", "Revert", "Show all changes"]);
    expect(panel()!.textContent).toContain("Partly staged");
    expect(panel()!.textContent).toContain("Line 4 is selected: Stage and Revert act on it.");
    expect(panel()!.querySelector("[role=alert]")!.textContent).toBe("the file has changed");
    expect([...panel()!.querySelectorAll("button")].map((button) => button.disabled)).toEqual([true, true, true, false]);
  });

  it("offers the whole file's changes and no button that only closes it", async () => {
    const onShow = vi.fn();
    await mount(<Peek peek={{ hunk: { kind: "added", start: 3, count: 1, old_start: 2 }, now: ["// new"], top: 100, left: 300, chosen: null }} actions={QUIET} onShow={onShow} onClose={() => undefined} />);
    const buttons = [...panel()!.querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Revert", "Show all changes"]);
    await act(async () => buttons[1]!.click());
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionGlobalConfig } from "motion/react";
import { BranchPanel } from "./BranchPanel";
import { Peek } from "./Peek";
import { indexStatus } from "./status";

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

  it("has nothing that writes to the repository and no button that only closes it", async () => {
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

describe("a gutter bar's peek", () => {
  const sides = () => [...panel()!.querySelectorAll("section")].map((side) => [side.getAttribute("aria-label"), side.querySelector("pre")!.textContent]);

  it("shows a changed stretch before and now", async () => {
    await mount(<Peek peek={{ hunk: { kind: "modified", start: 8, count: 2, old_start: 7, old_count: 1, removed: ["const slot = 30;"] }, now: ["const slot = 45;", "const late = true;"], top: 100, left: 300 }} onShow={() => undefined} onClose={() => undefined} />);
    expect(sides()).toEqual([
      ["Before", "const slot = 30;"],
      ["Now", "const slot = 45;\nconst late = true;"],
    ]);
    expect(panel()!.textContent).toContain("Before · 1 line");
    expect(panel()!.textContent).toContain("Now · 2 lines");
  });

  it("shows one side when lines were only added or only removed", async () => {
    await mount(<Peek peek={{ hunk: { kind: "deleted", start: 14, count: 0, old_start: 13, old_count: 1, removed: ["// retired"] }, now: [], top: 100, left: 300 }} onShow={() => undefined} onClose={() => undefined} />);
    expect(sides()).toEqual([["Before", "// retired"]]);
  });

  it("offers the whole file's changes and no button that only closes it", async () => {
    const onShow = vi.fn();
    await mount(<Peek peek={{ hunk: { kind: "added", start: 3, count: 1, old_start: 2 }, now: ["// new"], top: 100, left: 300 }} onShow={onShow} onClose={() => undefined} />);
    const buttons = [...panel()!.querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["Show all changes"]);
    await act(async () => buttons[0]!.click());
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});

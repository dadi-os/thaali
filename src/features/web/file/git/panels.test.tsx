// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionGlobalConfig } from "motion/react";
import { BranchPanel } from "./BranchPanel";
import { outdent, Peek, type PeekActions, type Peeked } from "./Peek";
import { indexStatus, readRefusal } from "./status";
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
const QUIET: PeekActions = { ext: "ts", staging: null, onStage: () => undefined, onRevert: () => undefined, busy: false, failure: null };

const rows = () => [...panel()!.querySelectorAll<HTMLButtonElement>("button.menu-item")];
const words = (row: Element) => [...row.querySelectorAll(".menu-text, .git-row__where, .menu-count, [role=img]")].map((part) => part.textContent).filter(Boolean);

describe("the branch panel", () => {
  it("is not there until the branch is pressed", async () => {
    await mount(<BranchPanel git={git} anchor={null} onOpen={() => undefined} onClose={() => undefined} />);
    expect(panel()).toBeNull();
  });

  it("is a menu: the branch the work is on is ticked, not pressed, with its distance; the commit and the words are its tooltip", async () => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} onClose={() => undefined} />);
    expect(panel()!.className).toContain("popover-glass--menu");
    const here = panel()!.querySelector("[aria-current]")!;
    expect(here.tagName).toBe("DIV");
    expect(words(here)).toEqual(["rooms", "↑2"]);
    expect(here.querySelector(".menu-tick")).not.toBeNull();
    expect(here.getAttribute("title")).toBe("3f2a9c1 · 2 commits ahead of origin/rooms");
    expect(panel()!.querySelector(".git-say[data-tone=due]")!.textContent).toBe("A merge is in progress");
  });

  it("lists each changed file as a row that closes the panel and shows the file", async () => {
    const onOpen = vi.fn();
    const onClose = vi.fn();
    await mount(<BranchPanel git={git} anchor={at} onOpen={onOpen} onClose={onClose} />);
    expect(rows().map(words)).toEqual([
      ["M", "main.go", "src"],
      ["D", "old.go", "src"],
    ]);
    await act(async () => rows()[1]!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(`${root}/src/old.go`);
  });

  it("offers no switching on a box that cannot, and never a form control, a bullet or a button that only closes it", async () => {
    await mount(<BranchPanel git={git} anchor={at} onOpen={() => undefined} branches={null} onSwitch={async () => undefined} onClose={() => undefined} />);
    expect(panel()!.querySelector("input")).toBeNull();
    expect(panel()!.querySelectorAll("ul, li, [role=radiogroup], select").length).toBe(0);
    expect(rows().map((row) => row.textContent!.toLowerCase()).filter((name) => /close|done|commit|push|pull|discard/.test(name))).toEqual([]);
  });

  it("is only the branch when nothing is changed", async () => {
    await mount(<BranchPanel git={{ ...git, files: new Map(), state: "none" }} anchor={at} onOpen={() => undefined} onClose={() => undefined} />);
    expect(rows()).toEqual([]);
    expect(panel()!.querySelector("[aria-current]")!.textContent).toContain("rooms");
    expect(panel()!.querySelector(".git-say")).toBeNull();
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
  const branchRows = () => rows().filter((row) => row.querySelector(".git-row__mark") === null);
  const type = async (text: string) => {
    const field = panel()!.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const open = async (onSwitch: (branch: string, remote: boolean) => Promise<void>, onClose = () => undefined, onOpen = (_: string) => undefined) => mount(<BranchPanel git={git} anchor={at} onOpen={onOpen} branches={BRANCHES} onSwitch={onSwitch} onClose={onClose} />);

  it("opens in its field, with the other local branches and the remote ones no local branch follows", async () => {
    await open(async () => undefined);
    expect(document.activeElement).toBe(panel()!.querySelector("input"));
    expect(branchRows().map(words)).toEqual([["main", "↓1"], ["origin/release"]]);
  });

  it("finds a branch by typing, which leaves the changed files out, and switches to it, then closes", async () => {
    const onSwitch = vi.fn(async () => undefined);
    const onClose = vi.fn();
    await open(onSwitch, onClose);
    await type("REL");
    expect(rows().map(words)).toEqual([["origin/release"]]);
    expect(panel()!.querySelector("[aria-current]")).toBeNull();
    await act(async () => rows()[0]!.click());
    expect(onSwitch).toHaveBeenCalledWith("origin/release", true);
    expect(onClose).toHaveBeenCalledTimes(1);
    await type("zzz");
    expect(panel()!.querySelector(".git-say")!.textContent).toBe("No branch has “zzz” in its name");
  });

  it("says a refusal in a line, with the files in the way as rows that open them and git's words in the tooltip", async () => {
    const refused = new ApiError('HTTP 409: {"error":{"type":"git_refused","message":"error: Your local changes to the following files would be overwritten by checkout:\\n\\tsrc/main.go\\nPlease commit your changes or stash them before you switch branches.\\nAborting"}}', "http://nas.dadi", "r", 409);
    const onClose = vi.fn();
    const onOpen = vi.fn();
    await open(() => Promise.reject(refused), onClose, onOpen);
    await act(async () => branchRows()[0]!.click());
    const said = panel()!.querySelector("[role=alert]")!;
    expect(said.textContent).toBe("Changed here, and different in main");
    expect(said.getAttribute("title")).toContain("Please commit your changes or stash them");
    expect(panel()!.textContent).not.toContain("Aborting");
    expect(onClose).not.toHaveBeenCalled();
    expect(words(rows()[0]!)).toEqual(["M", "main.go", "src"]);
    await act(async () => rows()[0]!.click());
    expect(onOpen).toHaveBeenCalledWith(`${root}/src/main.go`);
  });

  it("reads git's refusals", () => {
    expect(readRefusal("error: The following untracked working tree files would be overwritten by checkout:\n  notes.txt\n  a/b.txt\nPlease move or remove them before you switch branches.\nAborting", "main")).toMatchObject({ line: "Untracked here, and in main too", files: ["notes.txt", "a/b.txt"] });
    expect(readRefusal("fatal: a branch named 'main' already exists", "main")).toMatchObject({ line: "a branch named 'main' already exists", files: [] });
  });
});

describe("a gutter bar's peek", () => {
  const diff = () => [...panel()!.querySelectorAll(".git-diff__line")].map((line) => [line.getAttribute("data-side"), line.textContent, line.hasAttribute("data-dim")]);
  const names = () => rows().map((row) => row.textContent);
  const show = (hunk: Peeked["hunk"], now: string[], actions: Partial<PeekActions> = {}, chosen: Peeked["chosen"] = null, onShow = () => undefined) =>
    mount(<Peek peek={{ hunk, now, top: 100, left: 300, chosen }} actions={{ ...QUIET, ...actions }} onShow={onShow} onClose={() => undefined} />);
  const again = async () => {
    await act(async () => mounted?.unmount());
    document.body.innerHTML = "";
  };

  it("draws the change as one diff, what went over what came, with the indent they share taken off and no headings", async () => {
    await show({ kind: "modified", start: 8, count: 2, old_start: 7, old_count: 1, removed: ["    const slot = 30;"] }, ["    const slot = 45;", "      const late = true;"]);
    expect(diff()).toEqual([
      ["before", "const slot = 30;", false],
      ["now", "const slot = 45;", false],
      ["now", "  const late = true;", false],
    ]);
    expect(panel()!.className).toContain("popover-glass--menu");
    expect(panel()!.textContent).not.toMatch(/Before|Now|since the last commit|selected/);
  });

  it("shows one side when lines were only added or only removed", async () => {
    await show({ kind: "deleted", start: 14, count: 0, old_start: 13, old_count: 1, removed: ["// retired"] }, []);
    expect(diff()).toEqual([["before", "// retired", false]]);
  });

  it("takes off only the indent every line shares", () => {
    expect(outdent(["\t\ta", ""], ["\t\t\tb", "\t\tc"])).toEqual({ before: ["a", ""], now: ["\tb", "c"] });
    expect(outdent([], ["a", "  b"])).toEqual({ before: [], now: ["a", "  b"] });
  });

  it("offers Stage, Unstage or both by how much is staged, as menu rows", async () => {
    const onStage = vi.fn();
    const onRevert = vi.fn();
    const hunk = { kind: "added" as const, start: 3, count: 2, old_start: 2 };
    await show(hunk, ["a", "b"], { staging: { state: "none", stage: "P", unstage: null }, onStage, onRevert });
    expect(names()).toEqual(["Stage", "Revert", "Show all changes"]);
    expect(panel()!.querySelectorAll("button:not(.menu-item)").length).toBe(0);
    await act(async () => rows()[0]!.click());
    expect(onStage).toHaveBeenCalledWith("P", false);
    await act(async () => rows()[1]!.click());
    expect(onRevert).toHaveBeenCalledTimes(1);
    await again();
    await show(hunk, ["a", "b"], { staging: { state: "all", stage: null, unstage: "U" }, onStage });
    expect(names()).toEqual(["Unstage", "Revert", "Show all changes"]);
    await act(async () => rows()[0]!.click());
    expect(onStage).toHaveBeenLastCalledWith("U", true);
    await again();
    await show(hunk, ["a", "b"], { staging: { state: "part", stage: "P", unstage: "U" } });
    expect(names()).toEqual(["Stage the rest", "Unstage", "Revert", "Show all changes"]);
  });

  it("names the chosen lines in the rows that act on them and dims the others; a failure is one line with the rest in its tooltip", async () => {
    const hunk = { kind: "modified" as const, start: 3, count: 2, old_start: 3, old_count: 1, removed: ["old"] };
    await show(hunk, ["a", "b"], { staging: { state: "none", stage: "P", unstage: null }, failure: "the file has changed\nread it again", busy: true }, { start: 4, count: 1 });
    expect(names()).toEqual(["Stage line 4", "Revert line 4", "Show all changes"]);
    expect(diff().map((line) => line[2])).toEqual([true, true, false]);
    const said = panel()!.querySelector("[role=alert]")!;
    expect(said.textContent).toBe("the file has changed");
    expect(said.getAttribute("title")).toBe("the file has changed\nread it again");
    expect(rows().map((row) => row.disabled)).toEqual([true, true, false]);
    await again();
    await show(hunk, ["a", "b"], {}, { start: 3, count: 2 });
    expect(names()).toEqual(["Revert lines 3 to 4", "Show all changes"]);
    expect(diff().map((line) => line[2])).toEqual([false, false, false]);
  });

  it("offers the whole file's changes and no button that only closes it", async () => {
    const onShow = vi.fn();
    await show({ kind: "added", start: 3, count: 1, old_start: 2 }, ["// new"], {}, null, onShow);
    expect(names()).toEqual(["Revert", "Show all changes"]);
    await act(async () => rows()[1]!.click());
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { GitIndex } from "../git/status";

vi.mock("../../../../shared/api", () => ({ nas: {} }));

const { branchWords } = await import("./Header");
const { crumbs } = await import("./model");

const root = "/var/home/ankur/Projects/thaali";
const git = (change: Partial<GitIndex>): GitIndex => ({ root, branch: "main", detached: false, head: "", upstream: "", state: "none", ahead: 0, behind: 0, files: new Map(), folders: new Map(), ghosts: new Map(), partial: false, ...change });

describe("the file tab's address", () => {
  it("reads as the root's name and the way down from it, each folder a place to go", () => {
    expect(crumbs(root, root).map((part) => part.name)).toEqual(["thaali"]);
    expect(crumbs(root, `${root}/src/App.tsx`).map((part) => part.path)).toEqual([root, `${root}/src`, `${root}/src/App.tsx`]);
  });
});

describe("the header's branch", () => {
  it("says the branch, and how far it is ahead or behind only when it is", () => {
    expect(branchWords(git({})).short).toBe("main");
    expect(branchWords(git({ ahead: 2, behind: 1 })).short).toBe("main ↑2 ↓1");
    expect(branchWords(git({ detached: true })).short).toBe("detached");
  });

  it("keeps the whole of it for the tooltip", () => {
    expect(branchWords(git({ ahead: 1, files: new Map([[`${root}/a.ts`, "modified"]]) })).tip).toBe("On branch main · 1 commit ahead · 1 changed file");
    expect(branchWords(git({})).tip).toBe("On branch main · No changes");
  });
});

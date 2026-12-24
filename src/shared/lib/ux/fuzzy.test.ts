import { describe, expect, it } from "vitest";
import { fuzzyMatch, rank } from "./fuzzy";

describe("fuzzy", () => {
  it("needs the query's characters in order", () => {
    expect(fuzzyMatch("sch", "src/schedule.ts")).not.toBeNull();
    expect(fuzzyMatch("hcs", "src/schedule.ts")).toBeNull();
  });
  it("prefers a run in the file's name over scattered characters in the folders", () => {
    const ranked = rank(["school/archive/old.ts", "projects/schedule.ts"], "sch", (path) => path);
    expect(ranked[0]!.item).toBe("projects/schedule.ts");
  });
  it("reports where it matched, and keeps everything in order for an empty query", () => {
    expect(fuzzyMatch("ab", "a-b")!.at).toEqual([0, 2]);
    expect(rank(["b", "a"], " ", (x) => x).map((one) => one.item)).toEqual(["b", "a"]);
  });
});

import { describe, expect, it } from "vitest";
import { closeMatch, fuzzyMatch, rank } from "./fuzzy";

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

describe("closeMatch", () => {
  it("takes a run of the typed text, the name's first, and marks it", () => {
    expect(closeMatch("card", "projects/thaali/src/components/Card.tsx")?.at).toEqual([31, 32, 33, 34]);
    expect(closeMatch("thaali", "projects/thaali/src")?.at).toEqual([9, 10, 11, 12, 13, 14]);
    expect(closeMatch("card", "career/cards/old.txt")?.at).toEqual([7, 8, 9, 10]);
  });

  it("allows a gap or two in a short stretch but never a scatter across a path", () => {
    expect(closeMatch("crd", "Card.tsx")).not.toBeNull();
    expect(closeMatch("card", "career/resume/resume.pdf")).toBeNull();
    expect(closeMatch("term", "msu/semester-5/cse-431/materials")).toBeNull();
    expect(closeMatch("  ", "anything")).toBeNull();
  });

  it("scores a name that starts with the text above one that only holds it", () => {
    expect(closeMatch("card", "a/Card.tsx")!.score).toBeGreaterThan(closeMatch("card", "a/discard.ts")!.score);
  });
});

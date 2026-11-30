// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { countLabel, findOffsets, rangesIn, stepMatch } from "./search";

describe("findOffsets", () => {
  it("finds every occurrence ignoring case, without overlap, and nothing for a blank query", () => {
    expect(findOffsets("Gym on Monday; gym again. GYM", "gym")).toEqual([
      [0, 3],
      [15, 18],
      [26, 29],
    ]);
    expect(findOffsets("aaaa", "aa")).toEqual([
      [0, 2],
      [2, 4],
    ]);
    expect(findOffsets("anything", "  ")).toEqual([]);
  });

  it("takes the query literally, punctuation and all", () => {
    expect(findOffsets("costs $12.40 (net)", "$12.40 (")).toEqual([[6, 14]]);
    expect(findOffsets("a.b axb", "a.b")).toEqual([[0, 3]]);
  });
});

describe("stepMatch", () => {
  it("lands on the newest first, then steps and wraps at both ends", () => {
    expect(stepMatch(null, 5, -1)).toBe(4);
    expect(stepMatch(4, 5, -1)).toBe(3);
    expect(stepMatch(0, 5, -1)).toBe(4);
    expect(stepMatch(4, 5, 1)).toBe(0);
    expect(stepMatch(2, 0, 1)).toBeNull();
  });

  it("counts as N of M, says No matches, and says nothing before a query", () => {
    expect(countLabel(2, 12, "gym")).toBe("3 of 12");
    expect(countLabel(null, 0, "gym")).toBe("No matches");
    expect(countLabel(null, 0, " ")).toBe("");
  });
});

describe("rangesIn", () => {
  it("matches across Markdown's inline marks as one range, leaving the elements untouched", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>The <strong>bo</strong>ld plan, <code>bold()</code> and <a href='#'>BOLD</a></p><ul><li>bold</li></ul>";
    const before = root.innerHTML;
    const ranges = rangesIn(root, "bold");
    expect(ranges.map((range) => range.toString())).toEqual(["bold", "bold", "BOLD", "bold"]);
    expect(ranges[0]!.startContainer.textContent).toBe("bo");
    expect(ranges[0]!.endContainer.textContent).toBe("ld plan, ");
    expect(ranges[3]!.endContainer.nodeName).toBe("LI");
    expect(root.innerHTML).toBe(before);
  });

  it("ends a match that closes a text node just after that node, not in the next one", () => {
    const root = document.createElement("div");
    root.innerHTML = "<span>gym</span><span>gym</span>";
    const [first, second] = rangesIn(root, "gym");
    expect(first!.toString()).toBe("gym");
    expect(first!.endContainer).toBe(root.firstChild);
    expect(second!.toString()).toBe("gym");
  });
});

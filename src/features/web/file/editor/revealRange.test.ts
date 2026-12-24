import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { revealRange } from ".";

const doc = Text.of(["one", "two", "three", "four"]);

describe("revealRange", () => {
  it("puts a cursor at the start of a single line", () => {
    expect(revealRange(doc, { line: 2, col: 1 })).toEqual({ anchor: 4, head: 4 });
  });

  it("selects from the start line through the end of the last line of a range", () => {
    expect(revealRange(doc, { line: 2, col: 1, endLine: 3 })).toEqual({ anchor: 4, head: 13 });
  });

  it("clamps a range past the end of the file", () => {
    expect(revealRange(doc, { line: 3, col: 1, endLine: 99 }).head).toBe(18);
  });
});

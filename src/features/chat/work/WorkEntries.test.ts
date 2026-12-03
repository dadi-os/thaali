import { describe, expect, it } from "vitest";
import { tidy } from "./Thinking";

describe("tidy", () => {
  it("drops the blank lines around a thought so none draws under it", () => {
    expect(tidy("\n  Checking the ledger.\n\n")).toBe("Checking the ledger.");
    expect(tidy("one\n\ntwo\n")).toBe("one\n\ntwo");
  });
});

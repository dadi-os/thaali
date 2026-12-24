import { describe, expect, it } from "vitest";
import { parseTabHref } from "./tabLink";

describe("parseTabHref", () => {
  it("reads the tab id", () => {
    expect(parseTabHref("tab://tab_9f2c")).toBe("tab_9f2c");
  });
  it("refuses other schemes, empty ids and paths", () => {
    for (const href of ["tab://", "tab:///x", "tab://a/b", "file:///a", "https://x.com", "tab://%E0%A4%A"]) {
      expect(parseTabHref(href)).toBeNull();
    }
  });
});

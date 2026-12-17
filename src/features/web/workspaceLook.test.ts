import { describe, expect, it } from "vitest";
import { glyphOf, tintOf } from "./workspaceLook";

describe("how a workspace looks", () => {
  it("tints by palette name from Thaali's own hues, and leaves an unknown or absent colour untinted", () => {
    expect(tintOf("blue")).toBe("var(--tide)");
    expect(tintOf("teal")).toBe("var(--web-teal)");
    expect(tintOf("gray")).toBe("var(--ink-faint)");
    expect(tintOf("magenta")).toBeNull();
    expect(tintOf(undefined)).toBeNull();
  });

  it("marks it with an emoji, an icon of the set, or the first letter of its name", () => {
    expect(glyphOf("🧬", "Biology")).toEqual({ kind: "emoji", text: "🧬" });
    expect(glyphOf("book", "Literature")).toEqual({ kind: "icon", name: "book" });
    expect(glyphOf("bot", "application-manager")).toEqual({ kind: "icon", name: "sparkles" });
    expect(glyphOf("unheard-of", "Zed")).toEqual({ kind: "letter", text: "Z" });
    expect(glyphOf(undefined, "  scratch")).toEqual({ kind: "letter", text: "S" });
    expect(glyphOf("", "")).toEqual({ kind: "letter", text: "?" });
  });
});

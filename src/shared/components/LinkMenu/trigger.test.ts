import { describe, expect, it } from "vitest";
import { findTrigger, insertLink } from "./trigger";

describe("findTrigger", () => {
  it("finds an @ that starts the draft or follows whitespace, with what was typed after it", () => {
    expect(findTrigger("@", 1)).toEqual({ start: 0, query: "" });
    expect(findTrigger("look at @car", 12)).toEqual({ start: 8, query: "car" });
    expect(findTrigger("line one\n@x", 11)).toEqual({ start: 9, query: "x" });
  });

  it("reads only up to the caret", () => {
    expect(findTrigger("look at @card now", 11)).toEqual({ start: 8, query: "ca" });
  });

  it("asks for nothing inside a word, after a space, or with the caret away from an @ word", () => {
    expect(findTrigger("mail me a@b.com", 15)).toBeNull();
    expect(findTrigger("look at @card now", 17)).toBeNull();
    expect(findTrigger("no at sign", 10)).toBeNull();
    expect(findTrigger("@card ", 6)).toBeNull();
  });
});

describe("insertLink", () => {
  it("replaces the @ word with the link and a space, leaving the caret after the space", () => {
    const text = "look at @car";
    const trigger = findTrigger(text, text.length)!;
    expect(insertLink(text, trigger, text.length, "[Card.tsx](file:///a/Card.tsx)")).toEqual({ text: "look at [Card.tsx](file:///a/Card.tsx) ", caret: 39 });
  });

  it("keeps the text after the caret and adds no second space when one follows", () => {
    const text = "look at @car please";
    const trigger = findTrigger(text, 12)!;
    const done = insertLink(text, trigger, 12, "[A](agent://a)");
    expect(done.text).toBe("look at [A](agent://a) please");
    expect(done.text.slice(done.caret)).toBe("please");
  });
});

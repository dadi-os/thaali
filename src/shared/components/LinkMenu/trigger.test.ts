import { describe, expect, it } from "vitest";
import { findTrigger, insertAtCaret, insertLink } from "./trigger";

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

describe("a kind after the @", () => {
  it("keeps the one space after a kind as part of the word, so `@:file res` asks for files", () => {
    expect(findTrigger("Follow @:file res", 17)).toEqual({ start: 7, query: ":file res" });
    expect(findTrigger("@:shell ", 8)).toEqual({ start: 0, query: ":shell " });
    expect(findTrigger("@:fi", 4)).toEqual({ start: 0, query: ":fi" });
  });

  it("ends the word at a second space, or at a space after anything but a kind", () => {
    expect(findTrigger("@:file res now", 14)).toBeNull();
    expect(findTrigger("@card :file res", 15)).toBeNull();
    expect(findTrigger("a@:file res", 11)).toBeNull();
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

describe("insertAtCaret", () => {
  it("puts a dropped link at the caret with a space either side where one is needed", () => {
    expect(insertAtCaret("look at", 7, "[a](agent://a)")).toMatchObject({ text: "look at [a](agent://a) ", caret: 23 });
    expect(insertAtCaret("look at ", 8, "[a](agent://a)")).toMatchObject({ text: "look at [a](agent://a) ", caret: 23 });
    expect(insertAtCaret("", 0, "[a](agent://a)").text).toBe("[a](agent://a) ");
  });

  it("splits the text at a caret in the middle without doubling the space after", () => {
    const done = insertAtCaret("see  now", 4, "[a](agent://a)");
    expect(done.text).toBe("see [a](agent://a) now");
    expect(done.text.slice(done.caret)).toBe("now");
  });

  it("takes out only the link and the spaces that came with it, whatever was typed since", () => {
    for (const [text, caret] of [["look at", 7], ["look at ", 8], ["", 0], ["see  now", 4], ["a b", 1]] as const) {
      const done = insertAtCaret(text, caret, "[a](agent://a)");
      expect(done.takeOut(done.text)).toBe(text);
      expect(done.takeOut(`first ${done.text}and more`)).toBe(`first ${text}and more`);
    }
  });

  it("leaves a draft the link is no longer in alone", () => {
    expect(insertAtCaret("look at", 7, "[a](agent://a)").takeOut("something else")).toBeNull();
  });
});

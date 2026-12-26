import { describe, expect, it } from "vitest";
import { normalizeMathDelimiters } from "./math";

describe("normalizeMathDelimiters", () => {
  it("turns LaTeX-looking single-dollar spans into inline $$", () => {
    expect(normalizeMathDelimiters("ship it $\\rightarrow$ done, $x^2$ too")).toBe(
      "ship it $$\\rightarrow$$ done, $$x^2$$ too",
    );
  });

  it("leaves money alone", () => {
    const money = "That's $412 left, $5 and $10, or $ 20 total; costs $x each.";
    expect(normalizeMathDelimiters(money)).toBe(money);
  });

  it("sets an equation with no LaTeX marks, and a letter alone", () => {
    expect(normalizeMathDelimiters("The recurrence is $T(n) = 2T(n/2) + n$, for any $n$.")).toBe("The recurrence is $$T(n) = 2T(n/2) + n$$, for any $$n$$.");
  });

  it("leaves shell names and prices with operators alone", () => {
    const text = "Set $HOME/$USER or $PATH; the $5 + $20 plan costs $25.";
    expect(normalizeMathDelimiters(text)).toBe(text);
  });

  it("rewrites \\( \\) as inline dollars", () => {
    expect(normalizeMathDelimiters("so \\( a \\rightarrow b \\) holds")).toBe("so $$a \\rightarrow b$$ holds");
  });

  it("rewrites a \\[ \\] on its own lines as a $$ block", () => {
    expect(normalizeMathDelimiters("Sum:\n\n\\[\nx^2 + y^2\n\\]\n")).toBe("Sum:\n\n$$\nx^2 + y^2\n$$\n");
  });

  it("keeps a list item's indent on a display block", () => {
    expect(normalizeMathDelimiters("- item\n\n  \\[ e^{i\\pi} \\]")).toBe("- item\n\n  $$\n  e^{i\\pi}\n  $$");
  });

  it("rewrites a \\[ \\] inside a sentence as inline $$", () => {
    expect(normalizeMathDelimiters("then \\[x\\] follows")).toBe("then $$x$$ follows");
  });

  it("leaves code fences, code spans and escaped backslashes alone", () => {
    const source = "```tex\n\\(x\\)\n```\nuse `\\(y\\)` and \\\\(z\\\\)";
    expect(normalizeMathDelimiters(source)).toBe(source);
  });

  it("leaves an unclosed fence's contents alone", () => {
    const source = "text\n~~~\n\\[x\\]\n";
    expect(normalizeMathDelimiters(source)).toBe(source);
  });
});

import { describe, expect, it } from "vitest";
import { GAP, nextThought, stitch } from "./thought";

/** Hath's tail of `text`: the last 280 characters on one line, cut at a word with a leading … (as thoughtTail does). */
function tail(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= 280) return line;
  const cut = line.slice(-279);
  const space = cut.indexOf(" ");
  return `…${space >= 0 && space < 40 ? cut.slice(space + 1) : cut}`;
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

describe("stitch", () => {
  it("grows a short thought in place while it is whole", () => {
    expect(stitch("", "Reading the")).toBe("Reading the");
    expect(stitch("Reading the", "Reading the statement first")).toBe("Reading the statement first");
  });

  it("joins overlapping tails into the whole text, never dropping what it held", () => {
    const full = words(120);
    let held = "";
    for (const end of [30, 60, 75, 90, 110, 120]) held = stitch(held, tail(words(end)));
    expect(held).toBe(full.slice(0, full.length));
  });

  it("marks a gap when the text between two tails was never seen, and keeps both sides", () => {
    const first = tail(words(40));
    const later = tail(words(200));
    const held = stitch(stitch("", first), later);
    expect(held.startsWith(first)).toBe(true);
    expect(held).toContain(GAP);
    expect(held.endsWith(later.slice(1))).toBe(true);
  });

  it("ignores a tail it already holds", () => {
    const held = stitch("", tail(words(60)));
    expect(stitch(held, tail(words(60)))).toBe(held);
  });
});

describe("nextThought", () => {
  const at = "2026-12-01T20:00:00.000Z";
  it("starts again on a new step, keeping when the step began", () => {
    const one = nextThought(null, { step: 1, text: "First step", at });
    const two = nextThought(one, { step: 2, text: "Second step", at: "2026-12-01T20:00:05.000Z" });
    expect(two).toMatchObject({ step: 2, text: "Second step", startedAt: "2026-12-01T20:00:05.000Z" });
  });

  it("takes the proposed full text over stitching, and appends following deltas, marking a skipped one", () => {
    const full = nextThought(null, { step: 1, thinking: "All of it so far", seq: 1, at });
    expect(full.text).toBe("All of it so far");
    const more = nextThought(full, { step: 1, thinking: "All of it so far, and more", seq: 2, at });
    expect(more.text).toBe("All of it so far, and more");
    expect(nextThought(more, { step: 1, thinking: "stale", seq: 2, at }).text).toBe("All of it so far, and more");
    const d1 = nextThought(null, { step: 1, delta: "One ", seq: 1, at });
    const d2 = nextThought(d1, { step: 1, delta: "two ", seq: 2, at });
    expect(d2.text).toBe("One two ");
    expect(nextThought(d2, { step: 1, delta: "four", seq: 4, at }).text).toBe(`One two ${GAP}four`);
    expect(nextThought(d2, { step: 1, delta: "again", seq: 3, reset: true, at }).text).toBe("again");
  });
});

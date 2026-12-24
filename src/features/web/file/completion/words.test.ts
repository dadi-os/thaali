import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { wordOptions, wordsOf } from "./words";

const doc = (text: string) => Text.of(text.split("\n"));

describe("wordsOf", () => {
  it("counts words of three or more characters and keeps where each last ends", () => {
    const stats = wordsOf(doc("render render ab render_all"));
    expect(stats.get("render")).toEqual({ count: 2, last: 13 });
    expect(stats.has("ab")).toBe(false);
    expect(stats.get("render_all")?.count).toBe(1);
  });

  it("reads a document once", () => {
    const text = doc("alpha beta");
    expect(wordsOf(text)).toBe(wordsOf(text));
  });
});

describe("wordOptions", () => {
  it("offers the commonest words first and never the word being typed", () => {
    const text = doc("session session session sensor sen");
    const labels = wordOptions("sen", text, text.length, []).map((option) => option.label);
    expect(labels.indexOf("session")).toBeLessThan(labels.indexOf("sensor"));
    expect(labels).not.toContain("sen");
  });

  it("prefers a word used near the cursor to an equally common one far away", () => {
    const far = "distant ".repeat(2) + "x ".repeat(30_000);
    const text = doc(`${far}nearby nearby`);
    const options = wordOptions("", text, text.length, []);
    const boost = (label: string) => options.find((option) => option.label === label)!.boost!;
    expect(boost("nearby")).toBeGreaterThan(boost("distant"));
  });

  it("includes words of other open files, below the current file's", () => {
    const here = doc("handler handler");
    const there = doc("handler wiring wiring wiring");
    const options = wordOptions("", here, 0, [there]);
    const boost = (label: string) => options.find((option) => option.label === label)!.boost!;
    expect(boost("wiring")).toBeLessThan(boost("handler"));
    expect(options.filter((option) => option.label === "handler")).toHaveLength(1);
  });

  it("keeps boosts inside the range the editor accepts", () => {
    const text = doc("word ".repeat(5000));
    for (const option of wordOptions("", text, 0, [])) {
      expect(option.boost!).toBeGreaterThanOrEqual(-99);
      expect(option.boost!).toBeLessThanOrEqual(99);
    }
  });
});

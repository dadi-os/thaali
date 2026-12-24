import { describe, expect, it } from "vitest";
import { isDarkGlyph } from "./iconTone";

/** An RGBA image of `size` x `size`, each pixel from `paint(x, y)`. */
const image = (paint: (x: number, y: number) => [number, number, number, number], size = 8) =>
  Uint8ClampedArray.from(Array.from({ length: size * size }, (_, at) => paint(at % size, Math.floor(at / size))).flat());

const MARK = (x: number, y: number) => x >= 2 && x < 6 && y >= 2 && y < 6;

describe("dark glyph rule", () => {
  it("is true for a black mark on a transparent ground (GitHub's)", () => {
    expect(isDarkGlyph(image((x, y) => (MARK(x, y) ? [0, 0, 0, 255] : [0, 0, 0, 0])))).toBe(true);
    expect(isDarkGlyph(image((x, y) => (MARK(x, y) ? [31, 35, 40, 255] : [0, 0, 0, 0])))).toBe(true);
  });

  it("is false for a light glyph and for a full-colour icon", () => {
    expect(isDarkGlyph(image((x, y) => (MARK(x, y) ? [240, 240, 240, 255] : [0, 0, 0, 0])))).toBe(false);
    expect(isDarkGlyph(image((x, y) => (MARK(x, y) ? [230, 90, 40, 255] : [0, 0, 0, 0])))).toBe(false);
  });

  it("is false for a dark icon that fills its square with its own background", () => {
    expect(isDarkGlyph(image(() => [10, 10, 10, 255]))).toBe(false);
  });

  it("ignores faint antialiasing and is false for an empty image", () => {
    expect(isDarkGlyph(image((x, y) => (MARK(x, y) ? [240, 240, 240, 255] : [0, 0, 0, 40])))).toBe(false);
    expect(isDarkGlyph(image(() => [0, 0, 0, 0]))).toBe(false);
  });
});

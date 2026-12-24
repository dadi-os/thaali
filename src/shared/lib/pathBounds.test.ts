import { describe, expect, it } from "vitest";
import { AGENT_GLYPH_NAMES, ICON_NAMES, iconPath } from "../ui/Icon";
import { pathBounds } from "./pathBounds";

describe("path bounds", () => {
  it("measures lines, relative commands and arcs", () => {
    expect(pathBounds("M2 3h4v5H2z")).toMatchObject({ x0: 2, x1: 6, y0: 3, y1: 8, cx: 4, cy: 5.5 });
    const circle = pathBounds("M12 21a9 9 0 100-18 9 9 0 000 18z");
    expect(circle.cx).toBeCloseTo(12, 1);
    expect(circle.width).toBeCloseTo(18, 1);
  });

  it("is measurable for every extra glyph the icon set draws", () => {
    expect(AGENT_GLYPH_NAMES.length).toBeGreaterThan(0);
    for (const glyph of AGENT_GLYPH_NAMES) {
      const box = pathBounds(iconPath(glyph));
      expect(box.width, glyph).toBeGreaterThan(8);
      expect(box.height, glyph).toBeGreaterThan(8);
    }
    expect(ICON_NAMES.length).toBeGreaterThan(0);
  });
});

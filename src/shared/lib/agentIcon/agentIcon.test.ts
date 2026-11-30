import { describe, expect, it } from "vitest";
import { icons } from "../../../dev/fixtures/icons";
import { AGENT_GLYPH_NAMES, ICON_NAMES } from "../../ui/Icon";
import { AGENT_HUES, agentHue, agentInitials } from "./appearance";
import { AGENT_ICON_KEYS, AGENT_ICON_VERSION, catalogueGap, isAgentIconKey } from "./catalogue";
import { AGENT_ICON_GLYPHS } from "./glyphs";
import { pathBounds } from "./pathBounds";
import { iconPath } from "../../ui/Icon";

describe("the checked-in icon catalogue", () => {
  const served = icons();

  it("is exactly what Hath's GET /icons serves, in its order and version", () => {
    expect(served.version).toBe(AGENT_ICON_VERSION);
    expect([...AGENT_ICON_KEYS]).toEqual(served.icons);
    expect(new Set(AGENT_ICON_KEYS).size).toBe(AGENT_ICON_KEYS.length);
  });

  it("maps every key to a glyph the icon set draws", () => {
    const drawn = new Set<string>([...ICON_NAMES, ...AGENT_GLYPH_NAMES]);
    for (const key of served.icons) {
      const glyph = AGENT_ICON_GLYPHS[key as keyof typeof AGENT_ICON_GLYPHS];
      expect(glyph, `no glyph for ${key}`).toBeDefined();
      expect(drawn.has(glyph), `${key} maps to ${glyph}, which the icon set does not draw`).toBe(true);
    }
    expect(Object.keys(AGENT_ICON_GLYPHS).sort()).toEqual([...served.icons].sort());
  });

  it("adds a glyph to the set only where the catalogue needs one the set lacks", () => {
    const used = new Set<string>(Object.values(AGENT_ICON_GLYPHS));
    expect(AGENT_GLYPH_NAMES.filter((name) => !used.has(name))).toEqual([]);
    expect(AGENT_GLYPH_NAMES.filter((name) => ICON_NAMES.includes(name as never))).toEqual([]);
  });

  it("knows a key from one it cannot draw, and reports what a newer Hath serves", () => {
    expect(isAgentIconKey("graduation-cap")).toBe(true);
    expect(isAgentIconKey("graduationcap.fill")).toBe(false);
    expect(catalogueGap(served)).toEqual({ missing: [], newer: false });
    expect(catalogueGap({ version: 2, icons: [...served.icons, "telescope"] })).toEqual({ missing: ["telescope"], newer: true });
  });
});

describe("an agent's look", () => {
  it("keeps one hue per name, from the palette, spread across names", () => {
    expect(agentHue("finance-specialist")).toBe(agentHue("finance-specialist"));
    const hues = new Set(["career-manager", "networking-specialist", "resume-specialist", "health-specialist", "finance-specialist", "coding-manager", "browser-manager", "schedule-specialist"].map(agentHue));
    for (const hue of hues) {
      expect(AGENT_HUES).toContain(hue);
    }
    expect(hues.size).toBeGreaterThanOrEqual(4);
  });

  it("takes initials from the first two words' letters and skips numbers", () => {
    expect(agentInitials("networking-specialist")).toBe("NS");
    expect(agentInitials("career-manager")).toBe("CM");
    expect(agentInitials("cse-300-specialist")).toBe("CS");
    expect(agentInitials("dadi")).toBe("D");
  });
});

describe("path bounds", () => {
  it("measures lines, relative commands and arcs", () => {
    expect(pathBounds("M2 3h4v5H2z")).toMatchObject({ x0: 2, x1: 6, y0: 3, y1: 8, cx: 4, cy: 5.5 });
    const circle = pathBounds("M12 21a9 9 0 100-18 9 9 0 000 18z");
    expect(circle.cx).toBeCloseTo(12, 1);
    expect(circle.width).toBeCloseTo(18, 1);
  });

  it("is measurable for every glyph the catalogue draws", () => {
    for (const glyph of new Set(Object.values(AGENT_ICON_GLYPHS))) {
      const box = pathBounds(iconPath(glyph));
      expect(box.width, glyph).toBeGreaterThan(8);
      expect(box.height, glyph).toBeGreaterThan(8);
    }
  });
});

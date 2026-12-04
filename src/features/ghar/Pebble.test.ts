import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "../../shared/ui/Icon";
import { kindGlyph } from "./Pebble";

describe("a device kind's glyph", () => {
  it("is the table Khisso's GharLayout.symbol holds, kind for kind", () => {
    expect(
      (["light", "plug", "switch", "fan", "air_purifier", "thermostat", "air_conditioner", "heat_pump", "lock", "cover", "contact", "occupancy", "temperature", "humidity", "speaker", "tv", "camera", "doorbell", "robot_vacuum"] as const).map((kind) => [kind, kindGlyph(kind)]),
    ).toEqual([
      ["light", "bulb"],
      ["plug", "plug"],
      ["switch", "toggle"],
      ["fan", "fan"],
      ["air_purifier", "fan"],
      ["thermostat", "thermometer"],
      ["air_conditioner", "thermometer"],
      ["heat_pump", "thermometer"],
      ["lock", "lock"],
      ["cover", "blinds"],
      ["contact", "sensor"],
      ["occupancy", "motion"],
      ["temperature", "thermometer"],
      ["humidity", "droplet"],
      ["speaker", "speaker"],
      ["tv", "tv"],
      ["camera", "video"],
      ["doorbell", "video"],
      ["robot_vacuum", "vacuum"],
    ]);
  });

  it("falls back to the four dots for a kind with no glyph of its own, and every glyph is in the icon set", () => {
    expect(kindGlyph("other")).toBe("circles");
    expect(kindGlyph("washer")).toBe("circles");
    expect(ICON_NAMES).toEqual(expect.arrayContaining(["bulb", "plug", "toggle", "fan", "thermometer", "lock", "blinds", "sensor", "motion", "droplet", "speaker", "tv", "video", "vacuum", "circles"]));
  });
});

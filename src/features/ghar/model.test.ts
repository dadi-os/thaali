import { describe, expect, it } from "vitest";
import type { GharDevice } from "../../types/ghar";
import {
  activePreset,
  allOff,
  applyCommand,
  coverCommand,
  glowColor,
  groupLine,
  houseGroups,
  houseLayout,
  houseLine,
  liftCommand,
  pebbleLine,
  sectionLevelCommands,
  sectionSwitch,
  setpointCommand,
  stateLine,
  summarize,
  tagGroups,
  tagLights,
  untaggedDevices,
  warmthMireds,
  warmthPercent,
  whereOn,
} from "./model";

const AT = "2026-10-22T20:00:00.000Z";

type LightOptions = {
  on?: boolean;
  brightness?: number;
  white?: number;
  hue?: [number, number];
  tags?: string[];
  online?: boolean;
  modes?: string[];
};

function light(id: string, name: string, options: LightOptions = {}): GharDevice {
  const state: GharDevice["state"] = {};
  const put = (key: string, value: unknown) => {
    state[key] = { value, changed_at: AT };
  };
  put("on", options.on ?? false);
  put("brightness", options.brightness ?? 100);
  if (options.white !== undefined) {
    put("color_temp", options.white);
    put("color_mode", "color_temp");
  }
  if (options.hue !== undefined) {
    put("hue", options.hue[0]);
    put("saturation", options.hue[1]);
    put("color_mode", "hue_sat");
  }
  return {
    id,
    name,
    kind: "light",
    product_name: "Smart RGBTW Bulb",
    bridge_name: null,
    tags: (options.tags ?? []).map((tag) => ({ id: `t-${tag}`, name: tag })),
    capabilities: [
      { capability: "on_off", config: {} },
      { capability: "level", config: { min: 0, max: 100 } },
      { capability: "color", config: { modes: options.modes ?? ["hue_sat", "color_temp"] } },
    ],
    online: options.online ?? true,
    last_seen_at: AT,
    state,
  };
}

const desk = light("d1", "Desk Lamp", { on: true, brightness: 80, white: 357 });
const left = light("d2", "Left Nightstand", { hue: [13, 124], tags: ["Nightstands"] });
const right = light("d3", "Right Nightstand", { on: true, brightness: 60, hue: [13, 124], tags: ["Nightstands"] });
const kettle: GharDevice = {
  ...light("d4", "Kettle"),
  kind: "plug",
  capabilities: [{ capability: "on_off", config: {} }],
  state: { on: { value: true, changed_at: AT } },
  tags: [],
};

describe("grouping by tag", () => {
  const lamp = light("d8", "Reading Lamp", { on: true, tags: ["Nightstands", "all lights", "reading"] });

  it("lists every tag any device carries by name, a device under each of its tags", () => {
    const groups = tagGroups([desk, left, right, lamp, kettle]);
    expect(groups.map((group) => [group.tag.name, group.devices.map((device) => device.id)])).toEqual([
      ["all lights", ["d8"]],
      ["Nightstands", ["d2", "d3", "d8"]],
      ["reading", ["d8"]],
    ]);
  });

  it("finds the devices that carry no tag", () => {
    expect(untaggedDevices([desk, left, kettle]).map((device) => device.id)).toEqual(["d1", "d4"]);
    expect(tagGroups([desk, kettle])).toEqual([]);
  });

  it("orders the Home tile's cards: a tag with a light on first, the rest by name, a light on every card of its tags, none for a light with no tag", () => {
    const cards = tagLights([desk, left, right, lamp]);
    expect(cards.map((card) => [card.name, card.on, card.lights.length])).toEqual([
      ["all lights", 1, 1],
      ["Nightstands", 2, 3],
      ["reading", 1, 1],
    ]);
    expect(tagLights([left, desk]).map((card) => card.name)).toEqual(["Nightstands"]);
    expect(tagLights([])).toEqual([]);
  });
});

const unreachable = (device: GharDevice): GharDevice => ({ ...device, state: { ...device.state, reachable: { value: false, changed_at: AT } } });

describe("what a group and a device say", () => {
  it("reads a set of devices as one thing: lit lights, mixed power, mean brightness of the lit, the unreachable", () => {
    expect(summarize([desk, left, right, kettle])).toEqual({ devices: 4, lights: 3, on: 2, power: "mixed", dimmable: true, level: 70, unreachable: 0 });
    expect(summarize([left])).toMatchObject({ on: 0, power: "off", level: 0 });
    expect(summarize([desk, right])).toMatchObject({ power: "on" });
    expect(summarize([kettle])).toMatchObject({ lights: 0, power: null, dimmable: false });
  });

  it("says the partial state in words, and counts devices where there is no light", () => {
    expect(groupLine(summarize([desk, left, right]))).toBe("2 of 3 on");
    expect(groupLine(summarize([desk, right]))).toBe("All 2 on");
    expect(groupLine(summarize([desk]))).toBe("On");
    expect(groupLine(summarize([left]))).toBe("Off");
    expect(groupLine(summarize([kettle]))).toBe("1 device");
  });

  it("does not count a light Ghar cannot reach as on, whether it is not online or its bridge lost it", () => {
    const offline = light("d9", "Hall", { on: true, online: false });
    const lost = unreachable(light("d10", "Porch", { on: true }));
    expect(summarize([offline, lost, desk])).toMatchObject({ lights: 3, on: 1, power: "mixed", unreachable: 2 });
    expect(sectionSwitch([lost]).length).toBe(0);
  });

  it("says brightness when on, Off, Unreachable, or what the kind reports under Ghar's own state keys", () => {
    expect(stateLine(desk)).toBe("On · 80%");
    expect(stateLine(left)).toBe("Off");
    expect(stateLine({ ...desk, online: false })).toBe("Unreachable");
    expect(stateLine(unreachable(desk))).toBe("Unreachable");
    expect(stateLine(kettle)).toBe("On");
    const blind = { ...kettle, kind: "cover" as const, state: { open_percent: { value: 60, changed_at: AT } } };
    expect(stateLine(blind)).toBe("60% open");
    const heat = { ...kettle, kind: "thermostat" as const, state: { temperature: { value: 21.5, changed_at: AT }, heat_setpoint: { value: 21, changed_at: AT } } };
    expect(stateLine(heat)).toBe("21.5° · heat to 21°");
    const hall = { ...kettle, kind: "occupancy" as const, state: { occupancy: { value: true, changed_at: AT } } };
    expect(stateLine(hall)).toBe("Occupied");
    expect(stateLine({ ...hall, state: {} })).toBe("Reachable");
  });
});

describe("a device's pebble", () => {
  it("glows in a light's own hue or its white by colour temperature, warm white when it reports neither, and sage for anything else", () => {
    expect(glowColor(light("g1", "Hue", { on: true, hue: [127, 254] }))).toBe("hsl(180 100% 58%)");
    expect(glowColor(light("g2", "Warm", { on: true, white: 370 }))).toBe("rgb(255 226 188)");
    expect(glowColor(light("g3", "Candle", { on: true, white: 500 }))).toBe("rgb(255 180 107)");
    expect(glowColor(light("g4", "Between", { on: true, white: 262 }))).toBe("rgb(250 237 222)");
    expect(glowColor({ ...light("g5", "Plain", { on: true }), state: { on: { value: true, changed_at: AT } } })).toBe("rgb(255 226 188)");
    expect(glowColor(kettle)).toBe("var(--sage)");
  });

  it("says only the brightness under a lit dimmable light, and the state otherwise", () => {
    expect(pebbleLine(desk)).toBe("80%");
    expect(pebbleLine(left)).toBe("Off");
    expect(pebbleLine(kettle)).toBe("On");
    expect(pebbleLine(unreachable(desk))).toBe("Unreachable");
  });
});

describe("the house by tag", () => {
  const sofa = light("h1", "Sofa", { on: true, tags: ["all lights", "living"] });
  const shelf = light("h2", "Shelf", { tags: ["all lights", "living"] });
  const counter = light("h3", "Counter", { on: true, tags: ["all lights", "kitchen"] });
  const bed = light("h4", "Bed", { tags: ["all lights", "bedroom"] });
  const porch = light("h5", "Porch");

  it("lists the tag with the most devices first, then by name, and the untagged last only when there are any", () => {
    expect(houseGroups([sofa, shelf, counter, bed, porch]).map((group) => [group.name, group.devices.length, group.tag === null])).toEqual([
      ["all lights", 4, false],
      ["living", 2, false],
      ["bedroom", 1, false],
      ["kitchen", 1, false],
      ["Untagged", 1, true],
    ]);
    expect(houseGroups([sofa]).map((group) => group.name)).toEqual(["all lights", "living"]);
  });

  it("names the narrowest tags that hold every lit light, not the tag that holds them all", () => {
    expect(whereOn([sofa, shelf, counter, bed])).toEqual(["kitchen", "living"]);
    const hall = light("h6", "Hall", { on: true, tags: ["all lights"] });
    expect(whereOn([sofa, counter, hall])).toEqual(["kitchen", "living", "all lights"]);
  });

  it("does not say where when a lit light has no tag", () => {
    expect(whereOn([sofa, { ...porch, state: { ...porch.state, on: { value: true, changed_at: AT } } }])).toBeNull();
  });

  it("sums the house up in one line", () => {
    expect(houseLine([sofa, shelf, counter, bed])).toBe("2 lights on: kitchen and living");
    expect(houseLine([shelf, bed])).toBe("All lights are off");
    expect(houseLine([sofa, unreachable(bed)])).toBe("1 light on: living · 1 unreachable");
    expect(houseLine([kettle])).toBe("1 device");
    const many = ["a", "b", "c", "d"].map((tag, index) => light(`m${index}`, tag, { on: true, tags: [tag] }));
    expect(houseLine(many)).toBe("4 lights on");
  });
});

describe("the tag controls", () => {
  it("switches a tag off when any light is on, else every light on", () => {
    expect(sectionSwitch([desk, left]).map((c) => [c.id, c.command.command])).toEqual([["d1", "off"]]);
    expect(sectionSwitch([left, light("d7", "Other")]).map((c) => c.command.command)).toEqual(["on", "on"]);
    expect(allOff([desk, left, right]).map((c) => c.id)).toEqual(["d1", "d3"]);
  });

  it("sets every dimmable light under a tag to one brightness", () => {
    expect(sectionLevelCommands([desk, left, kettle], 30).map((c) => c.id)).toEqual(["d1", "d2"]);
  });
});

describe("accepted commands", () => {
  it("holds the state Ghar reports once a command is accepted", () => {
    const leveled = applyCommand(left, { capability: "level", command: "move_to", params: { level: 30 } });
    expect([leveled.state.on?.value, leveled.state.brightness?.value]).toEqual([true, 30]);
    const warm = applyCommand(right, { capability: "color", command: "temperature", params: { mireds: 454 } });
    expect([warm.state.color_temp?.value, warm.state.color_mode?.value]).toEqual([454, "color_temp"]);
    expect(activePreset(warm)).toBe("Candle");
    expect(applyCommand(desk, { capability: "on_off", command: "off" }).state.on?.value).toBe(false);
  });

  it("holds a cover's position and a thermostat's setpoint", () => {
    const blind = { ...kettle, kind: "cover" as const, capabilities: [{ capability: "cover" as const, config: {} }], state: { open_percent: { value: 60, changed_at: AT } } };
    expect(applyCommand(blind, liftCommand(25)).state.open_percent?.value).toBe(25);
    expect(applyCommand(blind, coverCommand("close")).state.open_percent?.value).toBe(0);
    const heat = { ...kettle, kind: "thermostat" as const, state: { heat_setpoint: { value: 21, changed_at: AT } } };
    expect(applyCommand(heat, setpointCommand(21.5)).state.heat_setpoint?.value).toBe(21.5);
  });

  it("maps the colour temperature slider between its ends and back", () => {
    expect(warmthPercent(500)).toBe(0);
    expect(warmthPercent(150)).toBe(100);
    expect(warmthMireds(1)).toBe(150);
    expect(warmthMireds(warmthPercent(370) / 100)).toBe(370);
  });
});

describe("the page's layout", () => {
  const room = (name: string, lights: number): GharDevice[] => Array.from({ length: lights }, (_, index) => light(`${name}-${index}`, `${name} ${index}`, { on: true, tags: [name] }));
  const house = (...sizes: number[]) => houseGroups(sizes.flatMap((lights, index) => room(`room ${String(index).padStart(2, "0")}`, lights)));

  it("opens a house of few tags on its devices at the largest pebbles that fit, side by side", () => {
    expect(houseLayout(house(3), 1100, 760)).toEqual({ mode: "open", columns: 1, pebble: 176 });
    expect(houseLayout(house(3, 2), 1100, 760)).toEqual({ mode: "open", columns: 2, pebble: 176 });
    expect(houseLayout(house(3, 3, 2), 1100, 760)).toEqual({ mode: "open", columns: 3, pebble: 128 });
  });

  it("shrinks the pebbles before it gives up showing the devices, and keeps the last row whole when it can", () => {
    const six = houseLayout(house(4, 3, 3, 2, 2, 1), 1100, 760);
    expect(six.mode).toBe("open");
    expect(six).toMatchObject({ columns: 3 });
    expect((six as { pebble: number }).pebble).toBeLessThan(176);
  });

  it("lists a house of many tags as rows that open, and one too small to fill the page as open cards that scroll", () => {
    expect(houseLayout(house(3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1), 1100, 760)).toEqual({ mode: "list" });
    expect(houseLayout(house(3, 3, 2), 620, 520)).toEqual({ mode: "open", columns: 2, pebble: 72 });
  });

  it("is the list until the page has been measured", () => {
    expect(houseLayout(house(3), 0, 0)).toEqual({ mode: "list" });
    expect(houseLayout([], 1100, 760)).toEqual({ mode: "list" });
  });
});
